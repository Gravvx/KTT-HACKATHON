// app/backend/test/chat.test.js
const { describe, it } = require('node:test');
const assert = require('node:assert');
const request = require('supertest');

process.env.NODE_ENV = 'test';
const app = require('../server');

describe('AI Citizen Assistant API', () => {
  it('POST /api/chat/message should answer streetlight escalation & complaint letter specifically', async () => {
    const res = await request(app)
      .post('/api/chat/message')
      .send({
        message: 'How do I escalate this civic issue: Broken streetlight near Park located at Civil Lines, Ward 14? Give me a complaint letter.',
        language: 'en'
      });

    assert.strictEqual(res.statusCode, 200);
    assert.ok(res.body.reply);
    assert.match(res.body.reply, /1912/);
    assert.match(res.body.reply, /Civil Lines, Ward 14/i);
    assert.match(res.body.reply, /Complaint Letter/i);
    assert.doesNotMatch(res.body.reply, /Please describe your civic issue/i);
  });

  it('POST /api/chat/message should answer Ayushman Bharat Ask AI scheme button specifically', async () => {
    const res = await request(app)
      .post('/api/chat/message')
      .send({
        message: 'Explain eligibility and documents required for Ayushman Bharat Healthcare (PM-JAY).',
        language: 'en'
      });

    assert.strictEqual(res.statusCode, 200);
    assert.match(res.body.reply, /Ayushman Bharat/i);
    assert.match(res.body.reply, /14555/);
    assert.doesNotMatch(res.body.reply, /Please describe your civic issue/i);
  });

  it('POST /api/chat/message should process Hindi query with Hindi response', async () => {
    const res = await request(app)
      .post('/api/chat/message')
      .send({
        message: 'सड़क पर बहुत बड़ा गड्ढा है, शिकायत कहाँ करें?',
        language: 'hi'
      });

    assert.strictEqual(res.statusCode, 200);
    assert.ok(res.body.reply);
    assert.strictEqual(res.body.language, 'hi');
  });

  it('POST /api/chat/message should maintain context across multi-turn history', async () => {
    const history = [
      { sender: 'user', text: 'There is an overflowing garbage dump near my colony.' },
      { sender: 'bot', text: 'You can file a report under Swachhata-MoHUA App.' }
    ];

    const res = await request(app)
      .post('/api/chat/message')
      .send({
        message: 'Draft a formal complaint letter for this issue at Kothrud.',
        language: 'en',
        history
      });

    assert.strictEqual(res.statusCode, 200);
    assert.match(res.body.reply, /1969/);
    assert.match(res.body.reply, /Complaint Letter/i);
  });

  it('GET /api/chat/history should return chat transcript log', async () => {
    const res = await request(app).get('/api/chat/history');
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.success, true);
    assert.ok(Array.isArray(res.body.history));
  });
});
