# Microsoft Outlook Profile Setup

The chat profile viewer can show Microsoft 365 / Outlook user details:
display name, email, job title, department, office location, phones and photo.
It uses Microsoft Graph with delegated sign-in. Each operator signs in with
their own Microsoft 365 account. No password is stored by this app.

## Fast path: admin PowerShell script

A Microsoft 365 admin can run this script from the project folder. It creates the
app registration, adds the redirect URI, adds the delegated permissions, grants
admin consent, creates a client secret, and writes the values into `.env`:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\setup-entra-outlook.ps1
```

For a production URL, add `-RedirectUri "https://your-domain/api/outlook/callback"`.
The script prints the tenant ID and client ID. It does not print the secret.

## 1. Create the Entra ID app registration (manual steps)

1. Open the Microsoft Entra admin center and go to **App registrations**.
2. Click **New registration**.
3. Name: `DXB OPS Chat Directory`.
4. Supported account types: **Accounts in this organizational directory only**.
5. Redirect URI: platform **Web**, value:
   - Local: `http://localhost:3000/api/outlook/callback`
   - Production: `https://<your-domain>/api/outlook/callback`
6. Click **Register**.
7. Copy the **Application (client) ID** and **Directory (tenant) ID**.

## 2. Create a client secret

1. Open **Certificates & secrets** > **Client secrets** > **New client secret**.
2. Copy the secret **Value** immediately. You cannot see it again.

## 3. Add API permissions

1. Open **API permissions** > **Add a permission** > **Microsoft Graph** > **Delegated permissions**.
2. Add: `User.Read`, `User.ReadBasic.All`, `User.Read.All`, `offline_access`, `openid`, `profile`, `email`.
3. Click **Grant admin consent** for your tenant. `User.Read.All` needs admin consent.

If you only have `User.Read` and `User.ReadBasic.All`, the profile still shows
name, email and photo, but job title, department and phones stay empty.

## 4. Set server environment variables

Add these to `.env` in the project folder:

```dotenv
MS_TENANT_ID="your-directory-tenant-id"
MS_CLIENT_ID="your-application-client-id"
MS_CLIENT_SECRET="your-client-secret-value"
MS_REDIRECT_URI="http://localhost:3000/api/outlook/callback"
```

Restart the server after you change `.env`.

## 5. Use it

1. Open the Chat tab.
2. Click the profile icon next to the operator name in Who's Online, or the
   profile icon near the current operator box.
3. Click **Connect Microsoft Outlook** and sign in with your work account.
4. The profile window shows your Microsoft 365 details. For other operators,
   the app searches the directory by their chat name. Use the search box to
   search by name or email if the automatic match is not correct.

## Endpoints added

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/outlook/status` | Is Outlook configured and connected |
| GET | `/api/outlook/login` | Start Microsoft sign-in |
| GET | `/api/outlook/callback` | OAuth callback (set as redirect URI) |
| GET | `/api/outlook/me` | Signed-in operator profile |
| GET | `/api/outlook/users?search=` | Search tenant directory |
| GET | `/api/outlook/users/:id/photo` | Profile photo proxy |
| POST | `/api/outlook/disconnect` | Clear the Outlook session |

Sessions stay in server memory for 8 hours. A server restart asks operators
to connect again.
