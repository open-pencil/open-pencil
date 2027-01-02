---
pageClass: guide
title: Your Cloud Account
description: Change your OpenPencil Cloud profile and email, choose comment emails, secure your sign-in, make access tokens, accept a server's terms, and delete your account.
---

# Your Account

Each Cloud server has its own account pages. Open them from **Account and security** in the server's **⋯** menu in **Settings → Cloud**, or from **Account settings** in the **⋯** menu beside **OpenPencil Cloud** on Home.

<GuideImage name="cloud/account/profile" alt="The account pages on Profile, with the picture, name, email, account ID, and Delete account" />

## Change Your Picture and Name

On **Profile**:

- **Upload picture** takes a PNG, JPEG, WebP, or GIF image. Drag and zoom it to choose what shows in the circle. **Remove**, once you confirm, goes back to your initials.
- **Change name** opens a dialog for your new name.

Signing in with Google uses your Google picture until you upload one. The server keeps every picture itself, so its pages never load them from Google or anywhere else.

Your **Account ID**, also on Profile, is what an administrator may ask for when you need help.

## Change Your Email

1. On **Profile**, click **Change email** and enter the new address. If you signed in a while ago, the server asks for your password first.
2. Open the link the server sends to the new address.

Your email changes once you open it. The old address gets a note saying which address is taking over.

## Choose Comment Emails

**Notifications** sets which comments you hear about by email:

- **All comments**: comments that mention you, and replies in threads you started or replied to.
- **Mentions only**: comments that mention you.
- **None**: no email about comments. You still see them, and new ones, in the editor.

## Turn On Two-Step Sign-In

**Sign-in and security** lists the ways you sign in. Keep at least one, so you can always get back in.

<GuideImage name="cloud/account/security" alt="Sign-in and security with Password, Authenticator app, and Passkeys" />

- **Password**: **Change** sets a new one.
- **Google, Apple, GitHub, or your organization's sign-in**, where the server offers them, link to your account as more ways to sign in.
- **Authenticator app**: **Set up** asks for a code from an app such as 1Password or Google Authenticator after you sign in. Copy or download the recovery codes it shows before you close the dialog: they're shown once.
- **Passkeys**: **Add passkey** lets you sign in with your device's screen lock instead of a code.

The server emails you when an authenticator app or a passkey is added or removed, and when your account is signed in from an address it has never been signed in from.

## Sign Out Other Sessions

**Sessions** lists every browser and desktop app signed in to your account, with when each was last active, and your recent sign-ins. Sign out any session you don't recognize, or all of them except the one you're using. If a sign-in wasn't you, change your password too.

## Make an Access Token

Access tokens let scripts and CI read and save your documents as you.

1. On **Access tokens**, click **New token**.
2. Name what will use it, choose **Read only** or **Read and write**, and when it expires: in 30 days, 90 days, or a year.
3. Click **Create token**, and copy the token somewhere safe, such as a CI secret. It's shown once.

<GuideImage name="cloud/account/new-token" alt="The New token dialog with a name, Read only access, and 90 days chosen" />

Send it as `Authorization: Bearer <token>`. A token reaches your workspaces and documents, with their uploads, versions, and Trash, and documents shared with you. It can't change how you sign in, make other tokens, or reach administration. A read-only token is refused anything that changes a document, with `403 insufficient_scope`.

The list shows each token's name, first characters, and when it was made, last used, and expires. **Revoke** stops anything using it at once. Tokens made before tokens had a choice of access can read and change.

## See Your Connected Apps

**Connected apps**, on a server that accepts apps, lists the [apps you connected](./apps) to your account, each with the workspace it reaches and whether it may change documents there. **Disconnect** stops the app at once; connecting it again asks you again.

## Accept the Terms

A server can ask you to accept its terms. Signing up shows a line saying that continuing means agreeing to them, with links to the terms and, where the server has one, its privacy policy. On your first sign-in, or after the server changes its terms, its pages open on **Accept the terms to continue**:

- **Accept and continue** records which version you accepted and when, and takes you on.
- **Decline and sign out** signs you out. You're asked again the next time you sign in.
- **Leave with your documents**, under **Don't want to accept?**, lets you download your files and delete your account without accepting.

Until you accept, the editor can't open the server's documents, and **Settings → Cloud** says **Accept this server's terms to keep using it**, with **Review terms** to open that page.

## Download Your Files and Delete Your Account

1. On **Profile**, click **Delete account…**. It lists what goes: the workspaces only you belong to, with their files; your membership in shared workspaces, whose files stay with the others; and your sign-in methods, sessions, and picture.
2. Click **Download all** to save your files first, in one zip.
3. Confirm. It can't be undone, and if you signed in a while ago the server asks for your password first.

**Download all** saves the files in the workspaces that go with your account, and the ones you created in shared workspaces, and names any it couldn't download. It leaves out:

- documents in Trash, so restore any you want first;
- documents an administrator blocked;
- documents other people created and shared with you;
- version history: each document is saved as it is now. To keep an earlier version, open it from **File → Show version history** and **Duplicate** it before you delete your account.

Restoring from Trash and opening version history both need the server's current terms accepted. If you're leaving without accepting them, Download all is what you can take.

If you're the only admin of a workspace other people still use, make one of them an admin first. The server's only administrator has to make someone else a server administrator first too.

On the hosted service, the [Privacy Policy](./legal/privacy#deleting) says how long deleted files are kept before they're removed for good. A self-hosted server's operator sets its own periods.
