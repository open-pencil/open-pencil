---
pageClass: guide
title: Photos
description: Fill a layer with a free stock photo from Unsplash or Pexels in OpenPencil.
---

# Photos

OpenPencil searches the free photo libraries of [Unsplash](https://unsplash.com) and [Pexels](https://www.pexels.com) from a layer's image fill. Both let anyone use their photos for free, and both ask for an API key to search them, which is free too. The key stays on your device.

Searching and using photos needs a network connection to the service you search.

## Fill a Layer With a Photo

Draw the frame or shape the photo should fill, then:

1. Open its fill and switch it to **Image**.
2. Choose **Stock photo** in the preview.
3. Before you type, the picker shows the service's own picks: Unsplash's editorial feed or Pexels' curated photos. Type what you're looking for, such as `mountains` or `coffee`; more results load as you scroll. Hover over a photo, or move to it with the arrow keys, to see who took it.
4. Pick one. It becomes the layer's image fill and keeps the fill's scale mode, so **Fill**, **Fit**, **Crop**, and **Tile** work on it as on any image.

The service button in the picker's header switches between Unsplash and Pexels. The picker opens on the one you used last, or on one with a key when that one has none. Until a service has a key, the picker says so: choose **Open Settings**, open the service in **Settings → Media**, follow **Get API key** to create one, paste it, and choose **Save**. **Test connection** tries the key you typed, or the saved one, with one request to the service.

An Unsplash app has two keys: paste its **Access Key**, not its Secret key. A new Unsplash app allows 50 requests an hour until Unsplash approves it for production; each search, each page of results, and each test counts.

Pexels has paused issuing new API keys. If you already have a Pexels key, it still works; otherwise use Unsplash.

## Crop a Photo

Select a layer with an image fill or stroke, then double-click it or choose **Crop** in the image picker. Double-clicking takes the topmost visible image; the picker crops the exact fill or stroke you opened. A text or a vector opens its own editor on a double-click, so crop its image from the picker. A **Tile** image is cropped from the **Fill** framing.

The whole picture shows dimmed behind the layer:

1. Drag a handle of the layer to crop. The layer changes size and the picture stays where it is. Hold <Keys mac="⇧" other="Shift" /> to keep the layer's ratio, or <Keys mac="⌥" other="Alt" /> to resize it from the middle.
2. Drag the picture, inside the layer or in its dimmed part, to move it under the layer.
3. Drag an edge or a corner of the picture to scale it. Hold <Keys mac="⌥" other="Alt" /> to scale it from its center, or <Keys mac="⌃" other="Ctrl" /> to stretch it. Drag the handle above its corner to turn it, with <Keys mac="⇧" other="Shift" /> in 15° steps.
4. In the picker, **Zoom** scales the picture. **Aspect ratio** crops the layer to the largest area of that ratio, which its handles then keep; **Free** lets them go. **Resize to fit** gives the layer the picture's size and place, so all of it shows.

Press <Keys mac="Enter" other="Enter" /> or <Keys mac="Esc" other="Esc" />, or click outside the picture, to leave crop mode and keep the crop. <Keys mac="Esc" other="Esc" /> during a drag cancels only that drag. The image itself is never cut: crop the layer again at any time to bring the rest back.

## Credits and Keys

Unsplash and Pexels ask that photos are credited to the people who took them; the picker names the photographer of each photo. OpenPencil tells Unsplash when one of its photos is used, as its API terms require.

Change or remove the keys in **Settings → Media**. The AI chat's stock photo tool uses the same keys.
