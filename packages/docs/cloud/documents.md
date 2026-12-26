---
pageClass: guide
title: Cloud Documents
description: Save documents to OpenPencil Cloud, find them on Home, see when one needs you, browse its version history, and restore it from Trash.
---

# Documents

A document on Cloud saves as you work, opens on every device you sign in on, and keeps its version history. Home lists them by workspace.

<GuideImage name="cloud/documents/home" alt="Home showing a team workspace's four documents with their thumbnails" />

## Make a Document on Cloud

On Home, open a workspace and click **New design**. The document is made in that workspace, and the button says which.

In **Shared with you**, New design makes the document in your own workspace. In Recent, or in a workspace where you can only view, it makes a file on your device.

## Save a Document to Cloud

1. Open the document, or make a new one.
2. Choose **File → Save to…**.
3. Pick a workspace, if you have more than one place to save to. The last place you used is chosen first, and workspaces where you can only view can't be chosen.

The Cloud copy opens in the same tab and saves as you work. A file you had open on your device keeps its last saved contents.

Saving can fail when the file is over the size the workspace allows, when the workspace is out of space, or when you're offline. Nothing changes on your device then.

## Find Documents on Home

Home's sidebar lists **Recent**, the workspaces of the server Home shows, **Shared with you**, **Trash**, and your storage bucket. On a phone, the same places are in a menu above the documents.

- A workspace shows its documents, how much of its storage they use, and your role in it. Every account starts with a workspace of its own.
- **Shared with you** lists documents people invited you to in workspaces you're not a member of.
- With more than one server connected, choose which one Home shows with **Show on Home** in **Settings → Cloud**.

At the server's own editor address, OpenPencil opens on Home, in your first workspace until you pick another place.

## When a Document Needs You

The tab's dot shows edits that haven't reached the server yet, as it does for any file. When something needs you, a status appears beside the document's name. Click it to see the workspace and server, and what you can do.

| Status                    | What it means                                                                                                                 |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| **Saved on this device**  | You're offline. Your changes are kept here and upload once you're back online.                                                |
| **Changed in two places** | Someone saved a newer version while you had changes the server didn't have.                                                  |
| **Couldn't save**         | The server refused the upload. Your changes are safe on this device; **Try again**, or sign in again if your sign-in expired. |
| **View only**             | You can look, select, copy, and follow others. Only Move and Hand are in the toolbar.                                         |
| **Update to edit**        | A newer version of OpenPencil opened the document to edit. **Update OpenPencil**, here or from where you installed it, to edit it again; until then you can view it. |

### Choose a Version After Changes in Two Places

This happens when you edited a document offline, or before you joined a session, while someone else saved a newer version. Nothing is lost until you choose. Click the status beside the name, then **Choose a version**:

- **Keep both** leaves the newer version as it is and saves yours next to it as "(your copy)". The tab moves to your copy.
- **Use the Cloud version** discards the changes on this device and shows the newer version.
- **Replace it with your version** uploads yours over the newer one for everyone.

**Decide later** keeps both versions until you come back to it.

## Work Across Versions of OpenPencil

Documents and files made in earlier versions open in this one. They are converted as they load, and nothing in them is lost. Libraries published from earlier versions do too, except for those from the first library format, which need publishing again.

Some versions change how a shared document is recorded. Once such a version opens a Cloud document to edit, versions from before the change can only view it until they update. From this version on, they say so beside the document's name and offer the update, or tell you to update OpenPencil from where you installed it. Other versions keep editing together. The web app is always the newest version.

Rooms without Cloud keep versions from before and after such a change apart: if someone can't see the others, update OpenPencil on both sides. Libraries published from this version need this version or a later one.

## Go Back to an Earlier Version

Choose **File → Show version history** to list the document's versions in the right sidebar, newest first. While the list is open, the document is read-only.

<GuideImage name="cloud/documents/version-history" alt="A document with Version history open, listing the current version and two named versions" />

- **Current version** is the document as it is now. Named versions show their title, description, who saved them, and when. Autosaves, which the server keeps as you work, are titled by their time.
- Click a version to look at it, read-only. Click **Current version** or close the list to go back.
- **Restore this version**, in the version's **⋯** menu, brings it back for everyone. The state it replaces stays in the history.
- **Duplicate**, in the same menu, makes a new document from the version. **Copy link** copies a link that opens the document with the version shown.

The filter at the top shows everyone's versions or only yours, and hides or shows autosaves. People who can only view see the history and can copy links, but can't change it.

## Name a Version

Choose **File → Save to version history…** (<Keys mac="⌥ ⌘ S" other="Ctrl Alt S" />), or click **+** in the version list. Give the document as it is now a title and say what changed.

A version's **⋯** menu edits its title and description, or deletes it.

## Share a Document's Address

In the web app, the address bar shows the Cloud document you're looking at, and the version you have open in its history, so you can reload or pass the address on. Opening the address signs you in to the document's server if needed, then opens the document for anyone with access to it.

A link to a server you've never used only names the server. Connect to it in **Settings → Cloud** first. To give people access, [share the document](./sharing).

## Restore a Deleted Document

Deleting a document in a workspace moves it to **Trash** for everyone who can open it.

1. Click **Trash** in Home's sidebar. It lists the documents deleted from your workspaces, with the workspace each came from, who deleted it and when, and how many days it has left.
2. Click **Restore** beside the document.

<GuideImage name="cloud/documents/trash" alt="Trash listing two deleted documents, each with days left, Restore, and Delete forever" />

The document goes back to its workspace with its version history. Anyone who could delete it can restore it.

The server deletes a document for good once its time runs out: 30 days, unless its administrators set another period. Until then it still counts toward the workspace's storage.

The document's owner and the workspace's admins can also click **Delete forever**. The document leaves Trash and stops counting toward storage at once, and this can't be undone. The server removes it within a few days, 7 unless its administrators set another period, and until then only a server administrator can bring it back.
