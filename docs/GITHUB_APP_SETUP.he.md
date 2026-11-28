# הגדרת GitHub App עבור IvritLM

המדריך מגדיר חיבור חד־פעמי שמאפשר לדף הניהול הסטטי ב־raw.githack.com להפעיל ולנהל תהליכים ישירות, בלי שרת Render ובלי Personal Access Token.

## יצירת האפליקציה

1. פתח GitHub → Settings → Developer settings → GitHub Apps → New GitHub App.
2. תן לה שם, למשל IvritLM Control Center.
3. בשדה Homepage URL אפשר להגדיר את כתובת דף הניהול: https://raw.githack.com/avtsye/IvritLM/main/site/index.html
4. הפעל Enable Device Flow.
5. ב־Repository permissions הגדר:
   - Actions: Read and write
   - Contents: Read-only
   - Metadata: Read-only (ברירת מחדל)
6. הגבל את ההתקנה לחשבון זה בלבד, והתקן את האפליקציה רק במאגר avtsye/IvritLM.
7. שמור והעתק את Client ID (לא App ID ולא Client Secret).
8. בדף הניהול הדבק את Client ID ולחץ שמירה, ואז התחבר.

## אבטחה

- אין להדביק Client Secret, Personal Access Token או סיסמה בדף.
- אסימון הגישה מתקבל מ־GitHub ונשאר בזיכרון JavaScript בלבד; רענון הדף מוחק אותו.
- ה־Client ID ציבורי ואינו סוד.
- הדף מאמת את זהות המשתמש ומרשה כרגע רק את החשבון avtsye.
- יש להגביל את התקנת האפליקציה למאגר IvritLM בלבד. אין להעניק הרשאות נוספות.
- אם אין אפשרות להתחבר, בדוק ש־Device Flow פעיל, שהאפליקציה מותקנת במאגר ושההרשאות נשמרו.

## פעולות זמינות בדף

- איסוף מקור אינטרנט או מאגר GitHub.
- קליטת טקסט או קובץ TXT.
- סריקה עצמאית של כל תיקיית Drive והפקת דוח קורפוס.
- אימון בסיסי ואימון שיחה.
- ניסויי השוואת גדלים.
- הערכת checkpoint קיים.
- צפייה בריצות ובשלבי עבודה, הורדת יומנים ותוצרים, ביטול ריצה והרצת שלבים שנכשלו מחדש.

הפעולות מתבצעות ב־GitHub Actions מאחורי הקלעים; המשתמש עובד מול לוח הניהול ואינו צריך לפתוח את טופסי Actions בעצמו.
