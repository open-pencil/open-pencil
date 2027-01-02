---
pageClass: guide
title: Connect a Cloud Server
description: Connect OpenPencil to OpenPencil Cloud or your team's server, sign in, and manage the servers you're signed in to.
---

# Connect a Server

OpenPencil keeps documents on a Cloud server once you connect to one: the hosted OpenPencil Cloud, or a server your team runs. You can connect to several and sign in to each.

## Connect to a Server

1. Open **Settings → Cloud** and click **Connect a server**.
2. Choose **OpenPencil Cloud** for the hosted service, or **Your team's server** and type the address your team uses.
3. Click **Continue**, then sign in.

<GuideImage name="cloud/connect/connect" alt="The Connect to OpenPencil Cloud dialog with Your team's server chosen and its address typed" />

OpenPencil checks that the address answers as an OpenPencil Cloud server before you sign in. It says so when nothing answers, when the address belongs to something else, or when the server runs a version this app doesn't support.

## Sign In

The ways to sign in come from the server: Google, Apple, GitHub, your organization's own sign-in, or email and password.

- **Email and password** work right in the dialog, in the desktop app and at the server's own editor address.
- **Google, Apple, GitHub, and your organization's sign-in**, and accounts with [two-step sign-in](./account#turn-on-two-step-sign-in), finish in your browser. At the server's own editor address you come back to the same tab. The desktop app shows a code; check that the browser shows the same one before you approve.

Servers that review new accounts say so before you sign up. Until an administrator approves you, Settings shows that your account is waiting.

## Create an Account

1. Click **Create an account** in the sign-in dialog.
2. Enter your name, your email, and a password of at least 8 characters, twice.
3. Open the link the server emails you, and come back to OpenPencil. Signing in finishes by itself.

## Manage Your Servers

**Settings → Cloud** lists each server you're connected to, with who is signed in to it. **On Home** marks the one Home shows; with more than one, choose another with **Show on Home** in its **⋯** menu.

<GuideImage name="cloud/connect/servers" alt="Settings on the Cloud tab with a server's menu open, showing Account and security, Sign out, and Disconnect server" />

- **Account and security** opens the server's [account pages](./account).
- **Sign out** ends the session on the server. If the server can't be reached, you stay signed in so you can try again.
- **Disconnect server** signs you out and forgets the server on this device. Your documents stay on the server, and you can connect again anytime. It warns you when documents still have changes that haven't reached the server, because disconnecting discards them.

When a server shows **Sign-in expired**, **Sign in** goes back to the same account.

## Where Your Sign-In Is Kept

The desktop app keeps your sign-in in the system's credential store. In the browser, a sign-in through the server's page lasts as long as the server's session. A sign-in with a code follows **Settings → General → Remember API keys on this device**.

At the server's own editor address, signing out goes back to its welcome page, unless the server lets you use its editor without an account and you chose to.
