from scripts import inspect_source


def test_intake_limits_support_up_to_25000_items():
    assert inspect_source.MAX_CRAWL_PAGES == 25_000
    assert inspect_source.MAX_SITEMAP_URLS == 25_000
    assert inspect_source.MAX_ARCHIVE_FILES == 25_000
    # The byte cap remains bounded to prevent unbounded storage and runtime use.
    assert inspect_source.MAX_TOTAL_CRAWL_BYTES == 100 * 1024 * 1024
    assert inspect_source.MAX_CORPUS_BYTES == 100 * 1024 * 1024
