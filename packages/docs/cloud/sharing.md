---
pageClass: guide
title: Sharing and Teams
description: Share OpenPencil Cloud documents by invitation or link, embed them in other sites, work in team workspaces, edit together, and report a shared document.
---

# Sharing and Teams

Share one document with the people who need it, or put your team in a workspace where everyone sees its documents. Everyone who opens a document edits it together, live.

## Share a Document

1. Open a Cloud document and click **Share**.
2. Type someone's email, choose **Can edit** or **Can view**, and click **Invite**.

<GuideImage name="cloud/sharing/share" alt="The Share dialog with one invited person, the workspace's access, and Anyone with the link set to Can view" />

They get an email with a link, and the invitation expires after seven days. Change someone's access, or remove it, in the list. Everyone in the document's workspace has the access the workspace gives them.

## Share by Link

1. In **Share**, under **General access**, choose **Anyone with the link**.
2. Choose **Can view** or **Can edit** beside it.
3. Click **Copy link**.

Where the server allows it, people open the link without an account. Otherwise they sign in to the server first, and the dialog says which. Some workspaces' plans turn links off, and the dialog says so too.

The server keeps only a fingerprint of each link, so a link can be copied only on the device that made it. On other devices, **Reset link** makes a new one you can copy, and the old link stops working. **Only people with access** turns the link off.

## Embed a Document in Another Site

A document shared with **Anyone with the link** can appear inside another site's page, such as a wiki, a blog post, or documentation, where the server allows it. The hosted service does.

1. In **Share**, click **Copy embed code**.
2. Paste it into the page's HTML.

The frame starts at 800 by 450 pixels; change its `width` and `height` to fit the page. It shows the document read-only, with its pages, **Zoom to fit**, and **Open in OpenPencil**, and keeps up with edits as people make them. Nobody in the document sees who is looking at it.

- Add `?theme=light` or `?theme=dark` to the frame's address, before the `#`, to choose its colors. Otherwise it follows the visitor's system.
- The frame never uses the visitor's account, so a document whose link needs signing in doesn't show.
- The embed code carries the link itself, so anyone who can read the page can open the document. **Reset link** or **Only people with access** stops every embed of the old link.

Community gallery documents embed the same way at `/embed/community/<id>` on their server, with `?version=<id>` for a named version.

A page that adds an `embedder` parameter with its origin to the frame's address, such as `?embedder=https%3A%2F%2Fexample.com`, or `&embedder=…` after `?version=`, always before a shared link's `#`, hears when the document shows, through the same messages a page framing the web app uses ([Embedding the web app](/developers/url-scheme#embedding-the-web-app)).

## Open an Invitation

1. Open the link in the invitation email. OpenPencil shows who invited you, to which document, and on which server. If you've never used that server, it warns you to sign in only if you trust it.
2. Sign in with the address the invitation was sent to. If you're signed in as someone else, choose **Use another account**.
3. Accept the invitation.

The document opens, and stays under **Shared with you** on Home.

Invitation and share links open in the browser. To use the desktop app, choose **Open in the desktop app** in the invitation, or on the notice that appears after a shared document opens. Your browser asks before it switches to the app.

## Make a Team Workspace

1. On Home, click **+** beside **OpenPencil Cloud** in the sidebar.
2. Name the workspace. You're its admin.
3. Click **Members** in the workspace's header, and invite people by email as an **Admin**, **Editor**, or **Viewer**.

<GuideImage name="cloud/sharing/members" alt="A workspace's Members dialog with an admin, an editor, and a viewer" />

Editors and admins change documents; viewers only look. An invitation arrives by email. If the server doesn't send email, copy the invitation link from the dialog and pass it on.

Opening a workspace invitation works like a document invitation: sign in with the invited address, choose **Join workspace**, and Home shows the workspace.

## Manage a Workspace

The **Members** dialog has three tabs:

- **Members** lists who is in the workspace and when each person joined. Admins change roles and remove people.
- **Invited**, for admins, lists invitations nobody has accepted yet, with who sent each one and when it expires. Invitations expire after seven days. **Resend** sends a new link, and the earlier one stops working; so does inviting the same address again.
- **Settings** renames the workspace, and holds leaving and deleting it.

Anyone can leave a workspace except its last admin: make someone else an admin first. Admins can delete a workspace once it holds no documents. Documents in Trash count until the server removes them: at the end of their time in Trash, or, for one deleted forever, once its grace period has passed (7 days, unless the server's administrators set another).

## Edit Together

Opening a Cloud document joins its live session: everyone who has it open sees each other's cursors and edits as they happen. One person's app saves the document for everyone, so editing together never makes your changes conflict.

People who open a link without an account, where the server allows it, join under the name OpenPencil gives them, or one they chose. They edit when the link allows it, but their app never saves to the server; someone signed in who can edit saves for them. Until then the live session keeps their edits, and the saved document and its version history catch up once that person opens it.

## Report a Shared Document

A document opened from a share link has a flag button, **Report this file**, beside the menu at the top of the window.

1. Click **Report this file**.
2. Choose what's wrong: spam or phishing, illegal content, copyright, harassment, or something else.
3. Add details and, if you want an answer, your email.

On a server that sends email, which the hosted service does, you then get a confirmation that the report arrived, and later what the administrators decided. Only the server's administrators see the report. They can dismiss it, or block the document so nobody can open it, its owner included, until they restore it.

On a server that sends email, the owner of the document's workspace gets an email when it's blocked, with the administrators' reason and where to contest it, and another when it's restored. On the hosted service you can also write to [abuse@openpencil.dev](mailto:abuse@openpencil.dev).
