"""Incremental training: every run resumes the last checkpoint when supplied."""
import hashlib
import json
import random
import time
from pathlib import Path

import torch
from torch.nn.utils import clip_grad_norm_

from .config import ModelConfig, TrainConfig
from .model import IvritLM


def read_corpus(path):
    p = Path(path)
    if not p.is_file():
        raise FileNotFoundError(f"Corpus file not found: {p}")
    text = p.read_text(encoding="utf-8-sig").strip()
    if len(text) < 100:
        raise ValueError("Corpus must contain at least 100 characters.")
    return text


def make_batch(tokens, batch_size, context_length, device, target_mask=None):
    if tokens.numel() <= context_length + 1:
        raise ValueError("Tokenized corpus is shorter than context_length + 2.")
    max_start = tokens.numel() - context_length - 1
    if target_mask is None:
        starts = torch.randint(0, max_start + 1, (batch_size,))
    else:
        eligible = torch.nonzero(target_mask[1:], as_tuple=False).flatten() + 1
        if eligible.numel() == 0:
            raise ValueError("No assistant target tokens are available for masked chat training.")
        targets = eligible[torch.randint(0, eligible.numel(), (batch_size,))]
        offsets = torch.randint(0, context_length, (batch_size,))
        starts = (targets - 1 - offsets).clamp(min=0, max=max_start)
    x = torch.stack([tokens[i:i + context_length] for i in starts])
    y = torch.stack([tokens[i + 1:i + context_length + 1] for i in starts])
    if target_mask is not None:
        mask = torch.stack([target_mask[i + 1:i + context_length + 1] for i in starts])
        y = y.masked_fill(~mask, -100)
    return x.to(device), y.to(device)


def _atomic_torch_save(payload, destination):
    destination = Path(destination)
    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_suffix(destination.suffix + ".tmp")
    torch.save(payload, temporary)
    temporary.replace(destination)


def train(corpus_path, output_dir, model_config=None, train_config=None,
          device_name="cpu", resume_from=None, loss_mask=None):
    from .tokenizer import ByteTokenizer

    model_config = model_config or ModelConfig()
    train_config = train_config or TrainConfig()
    model_config.validate()
    train_config.validate()
    if device_name.startswith("cuda") and not torch.cuda.is_available():
        raise RuntimeError("CUDA was requested but is not available.")
    device = torch.device(device_name)
    random.seed(train_config.seed)
    torch.manual_seed(train_config.seed)
    text = read_corpus(corpus_path)
    corpus_hash = hashlib.sha256(text.encode("utf-8")).hexdigest()
    tokenizer = ByteTokenizer()
    ids = torch.tensor(tokenizer.encode(text), dtype=torch.long)
    target_mask = None
    if loss_mask is not None:
        if len(loss_mask) != ids.numel() - 2:
            raise ValueError("Chat loss mask length must match the UTF-8 byte-token sequence.")
        # ByteTokenizer adds BOS/EOS around the text. Do not train on BOS; do
        # train the terminal EOS so the assistant learns where to stop.
        target_mask = torch.tensor([False, *loss_mask, True], dtype=torch.bool)
        if not target_mask.any():
            raise ValueError("Chat loss mask contains no assistant response tokens.")
    # Keep separate train, validation, and untouched final holdout partitions.
    minimum_partition = model_config.context_length + 2
    if ids.numel() < 3 * minimum_partition:
        raise ValueError("Corpus is too short for train, validation, and untouched holdout partitions.")
    validation_fraction = train_config.validation_fraction
    train_end = min(int(ids.numel() * (1 - 2 * validation_fraction)),
                    ids.numel() - 2 * minimum_partition)
    train_end = max(minimum_partition, train_end)
    validation_end = min(max(train_end + minimum_partition,
                             int(ids.numel() * (1 - validation_fraction))),
                         ids.numel() - minimum_partition)
    if train_end < minimum_partition or validation_end - train_end < minimum_partition:
        raise ValueError("Corpus is too short to create train, validation, and untouched holdout partitions.")
    train_tokens = ids[:train_end]
    val_tokens = ids[train_end:validation_end]
    train_mask = target_mask[:train_end] if target_mask is not None else None
    val_mask = target_mask[train_end:validation_end] if target_mask is not None else None
    if (val_tokens.numel() <= model_config.context_length + 1
            or (val_mask is not None and not val_mask.any())):
        val_tokens = train_tokens
        val_mask = train_mask

    model = IvritLM(model_config).to(device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=train_config.learning_rate)
    precision = train_config.mixed_precision
    if precision == "auto":
        precision = "bf16" if device.type == "cuda" and torch.cuda.is_bf16_supported() else ("fp16" if device.type == "cuda" else "no")
    if precision == "fp16" and device.type != "cuda":
        raise ValueError("fp16 mixed precision requires CUDA; use auto or bf16 on CPU.")
    if precision == "bf16" and device.type == "cuda" and not torch.cuda.is_bf16_supported():
        raise ValueError("This CUDA device does not support bfloat16.")
    amp_dtype = torch.bfloat16 if precision == "bf16" else torch.float16
    use_amp = precision in {"bf16", "fp16"}
    scaler = torch.cuda.amp.GradScaler(enabled=(precision == "fp16"))
    start_step = 0
    history = []
    corpus_hashes = []
    if resume_from:
        resume_path = Path(resume_from)
        if resume_path.is_file():
            # This is a project-generated checkpoint, not an untrusted user upload.
            state = torch.load(resume_path, map_location=device, weights_only=False)
            if state.get("model_config") != model_config.to_dict():
                raise ValueError("Checkpoint model configuration differs from this run; refusing an unsafe resume.")
            if state.get("tokenizer_type") != "utf8-byte-v1":
                raise ValueError("Checkpoint tokenizer is incompatible with this training code.")
            model.load_state_dict(state["model_state_dict"])
            optimizer.load_state_dict(state["optimizer_state_dict"])
            if state.get("scaler_state_dict") and precision == "fp16":
                scaler.load_state_dict(state["scaler_state_dict"])
            for group in optimizer.param_groups:
                group["lr"] = train_config.learning_rate
            start_step = int(state.get("global_step", state.get("step", 0)))
            history = list(state.get("history", []))
            corpus_hashes = list(state.get("corpus_hashes", []))
            rng = state.get("rng_state")
            if rng:
                torch.set_rng_state(rng["torch"].cpu())
                random.setstate(rng["python"])
                if torch.cuda.is_available() and rng.get("cuda"):
                    torch.cuda.set_rng_state_all([item.cpu() for item in rng["cuda"]])
            print(json.dumps({"event": "resume", "previous_global_step": start_step,
                              "previous_corpora": len(corpus_hashes)}))
        else:
            print(json.dumps({"event": "fresh_start", "reason": "no previous checkpoint found"}))
    if corpus_hash not in corpus_hashes:
        corpus_hashes.append(corpus_hash)

    started = time.time()
    final_step = start_step + train_config.steps
    model.train()
    optimizer.zero_grad(set_to_none=True)
    for global_step in range(start_step + 1, final_step + 1):
        accumulated_loss = 0.0
        for _micro_step in range(train_config.gradient_accumulation_steps):
            x, y = make_batch(train_tokens, train_config.batch_size, model_config.context_length, device, train_mask)
            with torch.autocast(device_type=device.type, dtype=amp_dtype, enabled=use_amp):
                _, micro_loss = model(x, y)
                scaled_loss = micro_loss / train_config.gradient_accumulation_steps
            scaler.scale(scaled_loss).backward()
            accumulated_loss += float(micro_loss.detach().item())
        scaler.unscale_(optimizer)
        clip_grad_norm_(model.parameters(), 1.0)
        scaler.step(optimizer)
        scaler.update()
        optimizer.zero_grad(set_to_none=True)
        local_step = global_step - start_step
        if local_step == 1 or local_step % train_config.log_interval == 0 or global_step == final_step:
            model.eval()
            with torch.no_grad():
                vx, vy = make_batch(val_tokens, min(train_config.batch_size, 4), model_config.context_length, device, val_mask)
                with torch.autocast(device_type=device.type, dtype=amp_dtype, enabled=use_amp):
                    _, val_loss = model(vx, vy)
            row = {"global_step": global_step, "run_step": local_step,
                   "train_loss": accumulated_loss / train_config.gradient_accumulation_steps,
                   "validation_loss": float(val_loss.item()),
                   "validation_perplexity": float(torch.exp(val_loss.float().clamp(max=20)).item()),
                   "elapsed_seconds": round(time.time() - started, 2),
                   "tokens_per_second_estimate": round(local_step * train_config.batch_size * model_config.context_length * train_config.gradient_accumulation_steps / max(time.time() - started, 1e-6), 2),
                   "mixed_precision": precision,
                   "gradient_accumulation_steps": train_config.gradient_accumulation_steps}
            history.append(row)
            print(json.dumps(row))
            model.train()

    out = Path(output_dir)
    out.mkdir(parents=True, exist_ok=True)
    tokenizer.save(str(out / "tokenizer.json"))
    checkpoint = {
        "model_state_dict": model.state_dict(),
        "optimizer_state_dict": optimizer.state_dict(),
        "scaler_state_dict": scaler.state_dict(),
        "global_step": final_step,
        "step": final_step,
        "model_config": model_config.to_dict(),
        "train_config": train_config.__dict__,
        "tokenizer_type": "utf8-byte-v1",
        "seed": train_config.seed,
        "corpus_sha256": corpus_hash,
        "corpus_hashes": corpus_hashes,
        "history": history[-2000:],
        "rng_state": {
            "torch": torch.get_rng_state(),
            "python": random.getstate(),
            "cuda": torch.cuda.get_rng_state_all() if torch.cuda.is_available() else [],
        },
    }
    _atomic_torch_save(checkpoint, out / "checkpoint.pt")
    summary = {
        "global_step": final_step,
        "steps_this_run": train_config.steps,
        "parameters": sum(p.numel() for p in model.parameters()),
        "final_train_loss": history[-1]["train_loss"],
        "final_validation_loss": history[-1]["validation_loss"],
        "elapsed_seconds": round(time.time() - started, 2),
        "device": str(device),
        "mixed_precision": precision,
        "gradient_accumulation_steps": train_config.gradient_accumulation_steps,
        "corpus_characters": len(text),
        "corpus_sha256": corpus_hash,
        "corpora_seen": len(corpus_hashes),
        "resumed": start_step > 0,
        "loss_masked": target_mask is not None,
        "loss_target": "assistant responses only" if target_mask is not None else "all next tokens",
    }
    (out / "metrics.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (out / "run-manifest.json").write_text(json.dumps({
        "summary": summary, "model_config": model_config.to_dict(),
        "train_config": train_config.__dict__, "corpus_hashes": corpus_hashes,
    }, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return summary
