// @ts-nocheck
// 🛰️ Rastreo desde la app abierta (web o dentro del APK): cada 5 min, de 6 am a 10 pm, manda la ubicación
// de la ruta al servidor para el mapa GPS RUTAS. Con la app cerrada lo hace el APK (v1.16+) por su cuenta.
import { useEffect } from "react";
import { supabase } from "./supabaseClient";

const CADA_MS = 5 * 60 * 1000;

async function mandar(ruta) {
  const h = Number(new Date().toLocaleString("en-US", { timeZone: "America/Mexico_City", hour: "numeric", hour12: false }));
  if (h < 6 || h >= 22 || document.visibilityState !== "visible" || !navigator.geolocation) return;
  try {
    const ult = Number(localStorage.getItem("ubic_web_ultimo") || 0);
    if (Date.now() - ult < CADA_MS - 15000) return;
  } catch (e) {}
  navigator.geolocation.getCurrentPosition(async (p) => {
    try {
      try { localStorage.setItem("ubic_web_ultimo", String(Date.now())); } catch (e) {}
      let bateria;
      try { const b = await navigator.getBattery?.(); if (b) bateria = Math.round(b.level * 100); } catch (e) {}
      const { data: ses } = await supabase.auth.getSession();
      await fetch("/api/push", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${ses?.session?.access_token || ""}` },
        body: JSON.stringify({ accion: "ubicacion", ruta, lat: p.coords.latitude, lng: p.coords.longitude, precision: p.coords.accuracy, velocidad: p.coords.speed, bateria, ts: p.timestamp }),
      });
    } catch (e) {}
  }, () => {}, { enableHighAccuracy: false, maximumAge: 2 * 60 * 1000, timeout: 20000 });
}

export function useRastreoWeb(ruta) {
  useEffect(() => {
    if (!/^(J\d{3}|SUP[12])$/.test(String(ruta || ""))) return;
    mandar(ruta);
    const id = setInterval(() => mandar(ruta), CADA_MS);
    const vis = () => mandar(ruta);
    document.addEventListener("visibilitychange", vis);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", vis); };
  }, [ruta]);
}
