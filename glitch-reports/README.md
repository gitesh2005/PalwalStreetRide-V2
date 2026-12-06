# Glitch reports

In the local game started with `npm run dev`, use **Report glitch → Save** or press **F7**. The reporter puts a JSON file in this folder and keeps a browser copy. On the hosted game, use **Download glitch report** to export the browser copies and import that file here.

```powershell
npm run glitches -- import "glitches (4).json"
npm run glitches -- list
npm run glitches -- resolve <id> "<verified fix>"
```

Imports preserve previously saved reports and their status. Resolving a report updates its original file with the fix and resolution time. The source capture stays available for review.
