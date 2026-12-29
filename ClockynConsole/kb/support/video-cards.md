---
title: Video card details (thumbnail, length and description)
summary: What the thumbnail, length and description of a guide video are, how the browser fills them in at upload time, the 2 MB image limit, how to change them later, and what the app shows.
category: Support
audience: operator
tags: video hub, thumbnail, duration, length, description, card, image, upload, edit, detect duration
page: videos.html
updated: 2026-12-29
related: video-hub, video-views, roles-and-permissions
---

Each guide video in the app's Support > Video Hub is shown as a card. Besides the name, a card can show a **thumbnail**, a **length** pill and a short **description**. All three are optional. This page explains where they come from and how to change them. Uploading, hiding and deleting videos are covered in [Video Hub](kb:video-hub). Only a super admin can upload or edit videos.

## What the app shows
- The **thumbnail** is the picture on the card. Without one the card shows a plain placeholder.
- The **length** is a pill such as 1:23, or 1:02:05 for a video over an hour. Without one the pill is left out.
- The **description** is one or two lines of plain text under the name. Without one the line is left out.

A video is never held back because one of these is missing. The app keeps its list for about five minutes, so a change can take that long to reach a phone that already has the screen open.

## Where the details come from
They come from your browser, on your computer, at the moment you choose the video file. Nothing is processed on the server.

1. The browser opens the file in a hidden player and reads its **length**.
2. It jumps about one second in (or to the middle of a very short video) and copies that frame as the **thumbnail**. The picture is scaled down to at most 640 pixels on its longest side and keeps its shape, so a portrait phone recording stays portrait.
3. Both appear in the **Thumbnail and length** box of the upload dialog, with a small preview of the picture.

When you click Upload, the video goes to storage first, then the thumbnail, then the console saves the video with its length, thumbnail and description. The progress line reads "Uploading...", "Uploading thumbnail..." and "Saving...".

## Choose your own picture or none
- **Remove thumbnail** drops the picture taken from the video. The video is then saved with no thumbnail.
- **Choose another image** lets you use your own picture instead. It must be a JPEG, PNG or WebP file of at most 2 MB. Anything else is refused with a message such as "The image is larger than 2 MB. Choose a smaller one." or "The image must be a JPEG, PNG or WebP file.", and the current picture stays.

## Write a description
Type up to 300 characters in **Description (optional)**. A counter shows how many you have used. Write what the video helps with, for example "Mark attendance in two taps, with or without a photo." Leave it empty to show no description.

## Change the details later
Click the pencil icon on a video to open **Edit video**.
- **Name and description**: change them and click **Save changes**. Clearing the description removes it from the card.
- **Thumbnail**: choose a new image (same limits) to replace it, or click **Remove thumbnail**. A new image is uploaded when you save. If it cannot be uploaded, nothing is saved and the dialog stays open so you can try again.
- **Length**: shown for information and not editable. If it is "not set", click **Detect duration**. The console reads the length from the stored video and saves it at once.

Videos uploaded before these details existed have no length and no thumbnail. Detect duration fixes the length. A thumbnail for such a video needs an image to be chosen, because the browser cannot copy a frame from a video that is already in storage: the storage bucket does not allow that without extra settings.

## What can go wrong
- **"The length and a thumbnail could not be read from this file"**: your browser could not read the file well enough, which can happen with some phone recordings. The upload still works. Choose an image yourself if you want a thumbnail. The length can be filled in later with Detect duration.
- **"The thumbnail was skipped"**: the video uploaded but its picture did not, for example because the connection dropped. The video is saved without a thumbnail. Open Edit and choose an image.
- **The thumbnail is missing in the list but you set one**: the preview link expires after a while. Click Refresh.
- **Detect duration says the length could not be read**: the stored video may not be a standard MP4 (H.264 video, AAC audio). Check that it plays in Preview.
- **No pencil icon**: your account is not a super admin.

## Common questions
### Does the browser upload the whole video twice?
No. The hidden player only reads the length and one frame. The video is uploaded once.

### Can I use a picture that is not from the video?
Yes. Use **Choose another image** in the upload dialog or in Edit.

### Why is the length not editable?
It is read from the file so that it is always correct. If it is missing, use Detect duration.

### Will the description appear in search?
The Videos tab search finds videos by name and by description. The app shows the description on the card.
