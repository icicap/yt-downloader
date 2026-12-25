const express = require('express');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.static('public'));

// 1. Video Download Endpoint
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
    ytDlp.stderr.on('data', (data) => { errorLog += data.toString(); });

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

// 2. Video Summary Endpoint
app.get('/summarize', (req, res) => {
    const videoUrl = req.query.url;
    const apiKey = process.env.GEMINI_API_KEY;

    if (!videoUrl) return res.status(400).json({ error: 'URL is required' });
    if (!apiKey) return res.status(500).json({ error: 'GEMINI_API_KEY is not set on the server.' });

    const baseName = `sub_${Date.now()}`;
    const outTemplate = path.join(os.tmpdir(), baseName);

    const ytDlp = spawn('yt-dlp', [
        '--js-runtimes', 'node',
        '--skip-download',
        '--write-sub',
        '--write-auto-sub',
        '--sub-lang', 'en.*,en',
        '--sub-format', 'vtt',
        '-o', outTemplate,
        videoUrl
    ]);

    let errorLog = '';
    ytDlp.stderr.on('data', (data) => { errorLog += data.toString(); });

    ytDlp.on('close', async (code) => {
        try {
            const tmpFiles = fs.readdirSync(os.tmpdir());
            const subFile = tmpFiles.find(f => f.startsWith(baseName) && f.endsWith('.vtt'));

            if (!subFile) {
                return res.status(404).json({ error: 'No English captions/transcript found for this video.' });
            }

            const subPath = path.join(os.tmpdir(), subFile);
            const rawVtt = fs.readFileSync(subPath, 'utf8');
            fs.unlink(subPath, () => {});

            // Clean VTT timestamps, tags, and consecutive duplicate lines
            const lines = rawVtt.split('\n')
                .map(l => l.replace(/<[^>]+>/g, '').trim())
                .filter(l => l && !l.startsWith('WEBVTT') && !l.startsWith('Kind:') && !l.startsWith('Language:') && !l.includes('-->') && !/^\d+$/.test(l));

            const deduped = lines.filter((line, idx) => line !== lines[idx - 1]);
            const transcript = deduped.join(' ').slice(0, 30000);

            const response = await fetch(`https://googleapis.com{apiKey}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    contents: [{
                        parts: [{
                            text: `Summarize this YouTube video transcript into a clear title overview followed by concise bullet-point takeaways:\n\n${transcript}`
                        }]
                    }]
                })
            });

            const data = await response.json();
            if (!response.ok) {
                throw new Error(data.error?.message || 'Gemini API error');
            }

            const summary = data.candidates?.[0]?.content?.parts?.[0]?.text || 'No summary generated.';
            res.json({ summary });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });
});

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
