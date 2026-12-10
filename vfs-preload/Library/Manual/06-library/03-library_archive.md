# Document Archive

Open [Library → Document Archive](https://susi.ai/library_archive.html) to keep reference material in your browser workspace. A topic is a folder under `/Library/Archive/`. For example, a topic named `Hardware` can hold a service manual, a parts list, and a set of lecture slides.

## Import documents

1. Choose an existing topic under **Upload destination**, or enter a **New topic name** and choose **Create topic**. The new folder becomes the upload destination.
2. Leave **Activate content for archive tool** checked to enable the batch. Clear it to save the batch with tool access off. Then drop files onto **Drop here or click here**, or use it to open the file picker.
3. Check the saved count and the file list below it. Each error names the affected file, so you can retry it separately. Select a filename to open its workspace copy in [Library Editor](02-library_editor.md).

Archive files are enabled by default. You can change tool access for any individual file in Library Editor after uploading it.

## What gets saved

| Source file | Workspace copy |
| --- | --- |
| Plain text, Markdown, CSV, TSV, JSON, YAML, logs, and other supported text files | The original filename and decoded text, including line breaks. |
| Word (`.docx`), PowerPoint (`.pptx`), Excel (`.xlsx`), PDF (`.pdf`) | A Markdown file containing the extracted text. For example, `Hardware/service.pdf` becomes `/Library/Archive/Hardware/service.md`. |

Conversion runs locally using the same document reader as [Chat attachments](../02-chat.md). Keep your source file for its original layout, images, or animations. Importing another document with the same output name adds a number, such as `service (2).md`, and preserves the earlier copy.

## Troubleshooting

Office files and PDFs can be up to 32 MiB each. For an image-only PDF, run optical character recognition (OCR) and import the searchable copy. For a password-protected document, export an unlocked copy. Save older Word or PowerPoint files (`.doc`, `.ppt`) in a supported format first. If a text file fails to decode, export it as UTF-8.

Switch topics to see their files, including documents already added through [File Explorer](../05-build-tools/04-app_build_explorer.md). File Explorer can also rename, move, or download them. A [Workspace backup](../07-configuration/09-configuration_workspace.md) includes the archive.
