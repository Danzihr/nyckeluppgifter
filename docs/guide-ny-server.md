# Guide: skapa pilotservern på nytt (på datorn)

Tar ungefär 30 minuter. Ha lösenordshanteraren öppen. Klistra aldrig in lösenord eller nycklar i chatten.

Den nya installationen kontrollerar mer själv:
- den skickar ett **testmejl** till dig innan något annat görs, och visar Scaleways svar om det inte går;
- installationssidan visar raderna **HTTPS:** och **E-post:**, så att vi ser vad som är fel.

## 1. Ta bort den gamla servern (UpCloud)

1. Logga in på **hub.upcloud.com** och gå till **Servers**, sedan **nyckeluppgifter-pilot**.
2. Tryck **Shut down** och vänta tills servern har stannat.
3. Tryck **Delete**. Kryssa i att lagringen och backuperna också ska tas bort.

## 2. Ta bort den gamla nyckeln (GitHub)

1. Öppna **github.com/Danzihr/nyckeluppgifter/settings/keys**.
2. Tryck **Delete** på nyckeln som heter **nyckeluppgifter** eller **pilotserver**.

## 3. Kontrollera Scaleway (5 minuter)

1. **Project ID:** gå till projektet **Nyckeluppgifter** och sedan **Project settings**. Spara Project ID i lösenordshanteraren om det skiljer sig från det du har där.
2. **Nyckeln:** gå till **IAM**, sedan **Policies** och **nyckeluppgifter-epost**. Ta en skärmbild av regeln och skicka den i chatten. Den visar bara behörigheter, inga hemligheter.

## 4. Skapa den nya servern (UpCloud)

Tryck **Deploy server** och välj samma inställningar som förra gången:

| Fält | Val |
|---|---|
| Location | **SE-STO1** (Stockholm) |
| Plan | **Starter**, 1 core, 2 GB, 20 GB |
| Storage | **Encrypted**, Standard |
| Simple backups | **Week plan** |
| Operating system | **Ubuntu Server 24.04 LTS** |
| SSH key | **utan-inloggning** |
| Hostname och namn | **nyckeluppgifter-pilot** |

Under **Initialization script** gör du så här:

1. Öppna filen `deploy/cloud-config.yaml`. Den nya versionen har jag skickat i chatten. Kopiera hela texten och klistra in den.
2. Byt bara orden BYT1–BYT6. Ingenting annat ändras.

| Rad | Vad som ska stå |
|---|---|
| BYT1 | din e-post (utan +) |
| BYT2 | ett **nytt** testlösenord, minst 10 tecken, bara a–z, A–Z, 0–9 och - (spara det) |
| BYT3 | **KID** från Actalis, paret för **90 dagar** |
| BYT4 | **HMAC** från Actalis, samma par för **90 dagar** |
| BYT5 | **Project ID** från Scaleway |
| BYT6 | **Secret key** från Scaleway |

Tryck **Deploy**. Skriv upp den nya **IP-adressen**.

## 5. Peka pilot på den nya servern (Loopia)

Gör det här direkt, så att adressen hinner slå igenom.

1. Gå till **DNS-editor** för nyckeluppgifter.se och leta upp **pilot**.
2. Ändra A-posten: **Data** = den nya IP-adressen, **TTL** = **300**.

## 6. Lägg in den nya nyckeln (GitHub)

1. Öppna `http://NY-IP` i webbläsaren. Skriv **http**, inte https.
2. Står det **E-posten fungerar inte** har servern stannat. Ta en skärmbild och skicka den i chatten.
3. Står det **E-posten fungerar**: kopiera den långa nyckeln och gå till **github.com/Danzihr/nyckeluppgifter/settings/keys/new**.
   - **Title:** pilotserver
   - **Key:** klistra in nyckeln
   - **Allow write access:** lämna rutan **tom**
   - Tryck **Add key**.

## 7. Vänta på KLAR

Efter 10–15 minuter ska de här raderna stå på sidan:

- `HTTPS: fungerar`
- `E-post: inbjudningarna är skickade`
- `KLAR`

Ta en skärmbild av sidan och skicka den i chatten. Det gäller oavsett om allt fungerar eller om det står något annat. Raderna uppdateras var 5:e minut.

## 8. Efteråt

- Ta bort anteckningen med dina uppgifter om du skrev dem någon annanstans.
- Fortsätt med första inloggningen. Den guidar jag dig igenom i chatten.
