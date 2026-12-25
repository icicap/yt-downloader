const express = require('express');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.static('public'));

app.get('/download', (req, res) => {
    const videoUrl = req.query.url;
    if (!videoUrl) return res.status(400).send('URL is required');

    const tempFile = path.join(os.tmpdir(), `yt_${Date.now()}.mp4`);

    const ytDlp = spawn('yt-dlp', [
        '--js-runtimes', 'node',
        '-f', 'b[ext=mp4]/b',
        '-o', tempFile,
        videoUrl
    ]);

    let errorLog = '';
    ytDlp.stderr.on('data', (data) => {
        errorLog += data.toString();
    });

    ytDlp.on('close', (code) => {
        if (code !== 0 || !fs.existsSync(tempFile)) {
            return res.status(500).send(`Download failed:\n${errorLog}`);
        }

        res.download(tempFile, 'video.mp4', (err) => {
            fs.unlink(tempFile, () => {});
            if (err) console.error('Send error:', err);
        });
    });
});

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
