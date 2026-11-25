import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut, createUserWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, query, where,
  writeBatch, serverTimestamp, Timestamp,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

// Dùng chung cấu hình với app phòng khám (public/firebase-config.js)
const cfg = window.FIREBASE_CONFIG;
export const app = initializeApp(cfg, "vendor-admin");
export const auth = getAuth(app);
export const db = getFirestore(app);
// Gmail chủ được quyền phát hành bản quyền (phải trùng với firestore.rules)
export const VENDOR_EMAIL = "nktienmanh@gmail.com";
export const BRAND = window.APP_BRAND || "Phần mềm Nha Khoa";

export {
  onAuthStateChanged, signInWithEmailAndPassword, signOut, createUserWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail,
  doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, query, where,
  writeBatch, serverTimestamp, Timestamp,
};
