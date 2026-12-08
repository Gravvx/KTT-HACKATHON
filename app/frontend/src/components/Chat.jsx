// app/frontend/src/components/Chat.jsx
import React, { useState } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { chatAPI } from '../services/api';

const Chat = () => {
  const { currentLanguage } = useLanguage();
  const [message, setMessage] = useState('');
  const [response, setResponse] = useState('');
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);

  const handleSend = async (overrideMsg = null) => {
    const query = (overrideMsg !== null ? overrideMsg : message).trim();
    if (!query) return;

    setLoading(true);
    try {
      const userKey = localStorage.getItem('civic_gemini_key') || null;
      const res = await chatAPI.sendMessage(query, currentLanguage, userKey, null, null, history);
      const reply = res.botResponse || res.reply || 'No response from assistant.';
      setResponse(reply);
      setHistory((prev) => [
        ...prev.slice(-6),
        { sender: 'user', text: query },
        { sender: 'bot', text: reply },
      ]);
      if (overrideMsg === null) setMessage('');
    } catch (err) {
      console.error('Chat error:', err);
      setResponse('⚠️ Error communicating with civic chat backend.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="p-4 border-2 border-black bg-white shadow-[4px_4px_0px_#000000]">
      <h3 className="text-base font-black uppercase text-black flex items-center gap-2 m-0">
        <span>💬</span> Quick Citizen Query Widget
      </h3>
      <div className="flex gap-2 mt-3">
        <input
          type="text"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSend()}
          placeholder="Ask about potholes, streetlights, water, pensions..."
          className="border-2 border-black p-2 text-sm flex-1 outline-none bg-zinc-50 focus:bg-white font-medium"
        />
        <button
          onClick={() => handleSend()}
          disabled={loading || !message.trim()}
          className="btn-neo bg-black hover:bg-zinc-900 disabled:opacity-50 text-[#a3ff00] border-2 border-black px-4 py-2 text-xs font-extrabold uppercase cursor-pointer"
        >
          {loading ? '...' : 'Ask AI ➔'}
        </button>
      </div>
      {response && (
        <div className="mt-3 p-3 bg-zinc-50 border-2 border-black text-xs sm:text-sm text-black whitespace-pre-line font-medium">
          <strong className="bg-[#a3ff00] text-black px-1.5 py-0.5 text-[10px] uppercase inline-block mb-1.5 border border-black">
            Civic Assistant Response
          </strong>
          <div>{response}</div>
        </div>
      )}
    </div>
  );
};

export default Chat;
