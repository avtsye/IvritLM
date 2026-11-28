# שינוי שיטת הניהול של IvritLM

הדף הישן השתמש ב־GitHub App Device Flow וביקש Client ID. שיטה זו הוסרה.

## השיטה החדשה

- דף הניהול ב־Raw.githack הוא ציבורי ואינו דורש התחברות.
- בקשות נפתחות באמצעות GitHub Issue Forms.
- הפעלת אימון, קליטת טקסט, סריקת Drive והערכה נעשית דרך דפי GitHub Actions הרשמיים.
- GitHub משתמש בחיבור הרגיל של המשתמש. אין צורך להפיק Personal Access Token או להעתיק אסימון לאתר.
- היסטוריית ריצות ציבורית מוצגת באתר ללא הזדהות.

## קישורים

- [מרכז הניהול](https://raw.githack.com/avtsye/IvritLM/main/site/index.html)
- [פתיחת בקשה חדשה](https://github.com/avtsye/IvritLM/issues/new/choose)
- [כל הבקשות](https://github.com/avtsye/IvritLM/issues)
- [GitHub Actions](https://github.com/avtsye/IvritLM/actions)

## הרשאות

אין מנגנון "אישור לעולמי עד" באתר סטטי. חשבון GitHub שמחזיק בהרשאות Owner או Write במאגר יכול לנהל את המאגר ולהפעיל Workflows, כל עוד ההרשאות והחשבון בתוקף. המשתמש אינו צריך להזין באתר סיסמה, Client ID או אסימון.

אין להפעיל Workflow אוטומטית מתוך Issue ציבורי. יש לבדוק בקשות, זכויות שימוש ותוכן לפני כל הפעלה.
