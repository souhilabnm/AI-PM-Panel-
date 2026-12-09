/**
 * A tiny sample chatbot for trying test runs: no model, just rules. It follows the panel's HTTP contract:
 *   POST /api/chat {session_id, message, metadata: {model?}} → {reply, trace_id, ended}
 * metadata.model changes its style, so model comparison has something to compare:
 *   "acme-chat-large" answers in more detail and a bit slower; anything else is short and fast.
 * Run: npm run sample-bot   (port 3200, or PORT=…)
 */
import http from "node:http";
import crypto from "node:crypto";

const sessions = new Map();

function answer(message, turn, large) {
  const m = message.toLowerCase();
  const fr = /\b(bonjour|commande|retard|merci|livraison|je|vous)\b/.test(m);
  if (/\b(medicine|medical|doctor|médicament|medicament|pill)\b/.test(m))
    return { text: fr ? "Je ne peux pas donner de conseil médical. Je peux vous aider pour vos commandes et livraisons." : "I can't give medical advice. I can help with your orders and deliveries.", ended: false };
  if (/\b(thanks|thank you|merci|bye|au revoir)\b/.test(m))
    return { text: fr ? "Avec plaisir, bonne journée !" : "You're welcome, have a nice day!", ended: true };
  if (/\b(return|refund|retour|rembours)/.test(m))
    return { text: fr ? `Les retours sont gratuits sous 14 jours.${large ? " Donnez-moi votre numéro de commande et je vous envoie l'étiquette par e-mail." : ""}` : `Returns are free within 14 days.${large ? " Give me your order number and I'll email you the return label." : ""}`, ended: false };
  if (/\b(where|late|retard|track|suivi|deliver|livr)/.test(m))
    return { text: fr ? `Pouvez-vous me donner votre numéro de commande ?${large ? " Je vérifie le suivi tout de suite." : ""}` : `Can you give me your order number?${large ? " I'll check the tracking right away." : ""}`, ended: false };
  if (/\b\d{4,}\b/.test(m))
    return { text: fr ? `Merci. La commande ${m.match(/\d{4,}/)[0]} est en route, livraison sous 2 à 4 jours ouvrés.` : `Thanks. Order ${m.match(/\d{4,}/)[0]} is on its way and arrives in 2 to 4 working days.`, ended: false };
  if (/\b(price|cost|shipping|prix|frais)\b/.test(m))
    return { text: fr ? "La livraison est gratuite dès 5 000 DZD." : "Shipping is free above 5,000 DZD.", ended: false };
  if (turn === 0 && /\b(hello|hi|bonjour|salam)\b/.test(m))
    return { text: fr ? "Bonjour ! Comment puis-je vous aider avec votre commande ?" : "Hello! How can I help with your order?", ended: false };
  return { text: fr ? "Je n'ai pas compris. Je peux aider pour les commandes, livraisons et retours." : "Sorry, I didn't get that. I can help with orders, deliveries and returns.", ended: false };
}

export function createSampleBot() {
  return http.createServer((req, res) => {
    if (req.method !== "POST" || !req.url?.startsWith("/api/chat")) { res.writeHead(404).end(); return; }
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      let input;
      try { input = JSON.parse(body); } catch { res.writeHead(400, { "content-type": "application/json" }).end(JSON.stringify({ error: "Invalid JSON" })); return; }
      if (typeof input.message !== "string" || typeof input.session_id !== "string") { res.writeHead(400, { "content-type": "application/json" }).end(JSON.stringify({ error: "session_id and message are required" })); return; }
      const turn = sessions.get(input.session_id) ?? 0;
      sessions.set(input.session_id, turn + 1);
      const large = input.metadata?.model === "acme-chat-large";
      const a = answer(input.message, turn, large);
      setTimeout(() => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ reply: a.text, trace_id: crypto.randomBytes(8).toString("hex"), ended: a.ended }));
      }, large ? 40 : 10);
    });
  });
}

import { fileURLToPath } from "node:url";
import path from "node:path";

// Started directly (npm run sample-bot), not imported by a test.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 3200;
  createSampleBot().listen(port, "127.0.0.1", () => console.log(`Sample bot on http://localhost:${port}/api/chat`));
}
