import type { User } from 'firebase/auth';
import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase.ts';
import type { ChatMessage, ChatThread } from './types.ts';

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128) || 'item';
}

export async function syncUserProfileToFirestore(user: User): Promise<void> {
  const uid = sanitizeId(user.uid);
  const path = `users/${uid}`;
  const isPhone = Boolean(user.phoneNumber && !user.emailVerified);
  const displayName = (
    user.displayName ||
    user.phoneNumber ||
    user.email ||
    'ChathuX User'
  ).slice(0, 100);

  try {
    const ref = doc(db, 'users', uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid,
        displayName,
        ...(user.email ? { email: user.email.slice(0, 160) } : {}),
        ...(user.phoneNumber ? { phoneNumber: user.phoneNumber.slice(0, 32) } : {}),
        authProvider: isPhone ? 'phone' : 'google',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName,
        ...(user.email ? { email: user.email.slice(0, 160) } : {}),
        ...(user.phoneNumber ? { phoneNumber: user.phoneNumber.slice(0, 32) } : {}),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function syncChatMetaToFirestore(uidRaw: string, chat: ChatThread): Promise<void> {
  const uid = sanitizeId(uidRaw);
  const chatId = sanitizeId(chat.id);
  const path = `users/${uid}/chats/${chatId}`;
  try {
    const ref = doc(db, 'users', uid, 'chats', chatId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        id: chatId,
        ownerId: uid,
        title: (chat.title || 'New Chat').slice(0, 80),
        model: chat.model,
        systemPrompt: (chat.systemPrompt || '').slice(0, 2000),
        messageCount: Math.min(chat.messages.length, 5000),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        title: (chat.title || 'New Chat').slice(0, 80),
        model: chat.model,
        systemPrompt: (chat.systemPrompt || '').slice(0, 2000),
        messageCount: Math.min(chat.messages.length, 5000),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function syncMessagePairToFirestore(
  uidRaw: string,
  chat: ChatThread,
  userMsg: ChatMessage,
  assistantMsg: ChatMessage
): Promise<void> {
  const uid = sanitizeId(uidRaw);
  const chatId = sanitizeId(chat.id);
  try {
    await syncChatMetaToFirestore(uid, chat);
    const userMsgId = sanitizeId(userMsg.id);
    await setDoc(doc(db, 'users', uid, 'chats', chatId, 'messages', userMsgId), {
      id: userMsgId,
      chatId,
      ownerId: uid,
      role: 'user',
      text: userMsg.text.slice(0, 16000),
      createdAt: serverTimestamp(),
    });
    const aiMsgId = sanitizeId(assistantMsg.id);
    await setDoc(doc(db, 'users', uid, 'chats', chatId, 'messages', aiMsgId), {
      id: aiMsgId,
      chatId,
      ownerId: uid,
      role: 'assistant',
      text: assistantMsg.text.slice(0, 16000),
      ...(assistantMsg.model ? { model: assistantMsg.model } : {}),
      ...(typeof assistantMsg.latencyMs === 'number'
        ? { latencyMs: Math.max(0, Math.min(600000, Math.round(assistantMsg.latencyMs))) }
        : {}),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}/chats/${chatId}/messages`);
  }
}

export async function deleteChatFromFirestore(uidRaw: string, chatIdRaw: string): Promise<void> {
  const uid = sanitizeId(uidRaw);
  const chatId = sanitizeId(chatIdRaw);
  const path = `users/${uid}/chats/${chatId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'chats', chatId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
