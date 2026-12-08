// app/backend/routes/translate.js
const express = require('express');
const router = express.Router();
const translationService = require('../utils/translation');

const langNames = {
  en: 'English',
  hi: 'Hindi (हिंदी)',
  mr: 'Marathi (मराठी)',
  bn: 'Bengali',
  te: 'Telugu',
  ta: 'Tamil',
  gu: 'Gujarati',
  kn: 'Kannada',
};

// Translate text
// POST /api/translate/text
router.post('/text', async (req, res) => {
  try {
    const { text, targetLanguage, sourceLanguage } = req.body;

    if (!text || !targetLanguage) {
      return res.status(400).json({ error: 'Text and target language are required' });
    }

    const result = await translationService.translateText(
      text,
      targetLanguage,
      sourceLanguage
    );

    res.json(result);
  } catch (error) {
    console.error('Translation route error:', error);
    res.status(500).json({ error: 'Translation failed' });
  }
});

// Transcribe & Translate spoken audio (MediaRecorder fallback for Chrome/Brave WebSpeech network blocks)
// POST /api/translate/speech
router.post('/speech', async (req, res) => {
  try {
    const { audioData, mimeType = 'audio/webm', targetLanguage = 'hi', sourceLanguage = 'auto', apiKey = null } = req.body;

    if (!audioData) {
      return res.status(400).json({ error: 'Audio data is required' });
    }

    const activeKey = apiKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    if (!activeKey) {
      return res.status(503).json({
        error: 'Live audio transcription requires a configured GEMINI_API_KEY.',
      });
    }

    const cleanMime = (mimeType || 'audio/webm').split(';')[0];
    const targetName = langNames[targetLanguage] || targetLanguage;
    const sourceHint = sourceLanguage && sourceLanguage !== 'auto' ? langNames[sourceLanguage] || sourceLanguage : 'auto-detected';

    const prompt = `Listen carefully to the attached audio recording (spoken in ${sourceHint}).
1. Transcribe the exact spoken words in "originalText".
2. Translate the spoken sentence accurately into ${targetName} in "translatedText".
3. Identify the 2-letter ISO language code of the spoken audio in "sourceLang" (e.g. "en", "hi", "mr").

Respond strictly in valid JSON with keys: {"originalText": "...", "translatedText": "...", "sourceLang": "..."}`;

    const requestBody = {
      contents: [
        {
          role: 'user',
          parts: [
            { inline_data: { mime_type: cleanMime, data: audioData } },
            { text: prompt },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: 'application/json',
      },
    };

    const models = ['gemini-3-flash-preview', 'gemini-flash-lite-latest', 'gemini-2.5-flash'];
    for (const model of models) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 18000);
      try {
        const response = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${activeKey}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(requestBody),
            signal: controller.signal,
          }
        );

        if (response.ok) {
          const data = await response.json();
          const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
          const parsed = JSON.parse(rawText);
          return res.json({
            originalText: parsed.originalText || '',
            translatedText: parsed.translatedText || '',
            sourceLang: parsed.sourceLang || sourceLanguage,
            targetLang: targetLanguage,
            provider: model,
          });
        }
      } catch (err) {
        console.warn(`Speech translate failed on ${model}:`, err.message);
      } finally {
        clearTimeout(timeoutId);
      }
    }

    res.status(503).json({
      error: 'Voice audio transcription service temporarily busy. Please type your text or try again shortly.',
    });
  } catch (error) {
    console.error('Speech translation error:', error);
    res.status(500).json({ error: 'Voice transcription & translation failed' });
  }
});

// Detect language
// POST /api/translate/detect
router.post('/detect', async (req, res) => {
  try {
    const { text } = req.body;

    if (!text) {
      return res.status(400).json({ error: 'Text is required' });
    }

    const language = await translationService.detectLanguage(text);
    res.json({ detectedLanguage: language });
  } catch (error) {
    console.error('Language detection error:', error);
    res.status(500).json({ error: 'Language detection failed' });
  }
});

module.exports = router;
