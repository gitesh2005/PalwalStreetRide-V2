Local radio
===========

Place your own licensed MP3, OGG, or M4A files here. In index.html, add one
entry to the local station's STATIONS.tracks array per file. Replace TITLE
and FILENAME_WITH_EXTENSION with the actual values:

  { title: 'TITLE', file: 'music/FILENAME_WITH_EXTENSION' }

Serve the game over HTTP(S) so it can read your files. The hosted game will
only play the files that you supply to that server. A missing entry is skipped.
The music files in this directory are Git-ignored.

YouTube
=======

In the YouTube station's STATIONS.tracks array, add { videoId: 'ID' } for a
video or { playlistId: 'ID' } for a playlist. You can also include a title.
Use the value of v= or list= in the corresponding YouTube link. Select the
station and use the visible player's Play button if the browser requires it.
No YouTube audio needs to be downloaded.
