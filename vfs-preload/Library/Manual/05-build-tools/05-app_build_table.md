# Table editor, spreadsheets, and formulas

[Table editor](https://susi.ai/app_build_table.html) opens and edits data in grids. Use **New table** for a CSV-style table or **New workbook** for an Excel-style workbook with worksheets and formulas. Use **Open…** to select a workspace file or a file from your computer. The supported data formats include CSV, XLSX, JSON Lines (JSONL), and Apache Parquet.

Open **Thinking…** during a chat reply to watch reasoning text from a model that shares it. The disclosure can stay closed while you work.

## Import, clean, and save data

1. Open a CSV file. In **Import CSV**, check the preview and choose **Auto-detect**, **Comma**, **Semicolon**, or **Tab** as the delimiter.
2. Double-click a cell or use F2 to edit it. Use the address box to go to a cell or range, such as `B2:B80`. Shift+arrow extends the selection. Drag the selection handle to extend a series, or drag row numbers and column headings to reorder them.
3. In **Data**, use **Column options…** for filtering, **Sort…** to sort by multiple columns, or **Replace…** for a scoped find-and-replace or type conversion. Review the conversion preview before applying it, especially when values have leading zeros or a comma decimal separator.
4. **Save** writes the working file. **Save as…** lets you choose **Workspace** or **Computer** and an output format. Use **Export visible rows…** to export the current filtered view. Use XLSX when you need multiple sheets, workbook formulas, charts, or formatting.

## Spreadsheet formulas, formatting, and charts

In Workbook mode, type `=SUM(B2:B20)` to total values or `=IF(C2>0,"In stock","Out")` for a condition. Click a cell while entering a formula to add its reference. Press F4 to switch among relative and absolute references such as `B2` and `$B$2`. Open **Formula help** with F1 or **ƒx ?** to look up syntax and examples. Reference another worksheet as `=Data!A3`.

Use **Home** for number formats, alignment, wrapping, fill, conditional highlights, and AutoSum. Under **Insert → Chart from selection…**, choose a column, line, or pie chart and whether series run across rows or columns. Select headers and data together if the chart needs labels. Use the worksheet tabs to switch sheets or add a new one.

## AI formulas and Table Chat

`=CHAT(A1)` and `=LLM(A1)` ask the configured chat model using the cell’s content as the prompt. The two functions share a saved answer for the same question. Use **Calculate unanswered** to work through cells without cached responses. XLSX can preserve the formula and its answer.

For a one-off question, select a range and open **Chat** or press Ctrl+I or Command+I. Ask “Which values in this range look inconsistent?” or “Propose formulas for the totals.” Table Chat uses the builder profile’s table tools to read selected cells or propose edits. Review the **Before** and **After** values and choose **Apply** if you want to make the changes. Save afterward. The configured API model receives the cell data included in its request. See [Robot Profiles](../05-robot-build-tools/02-robot_profiles.md) and [Chat Models](../07-configuration/01-configuration_chat_models.md).
