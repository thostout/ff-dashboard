// advice.ts — the ADVICE ON/OFF switch (Step 7).
// ON: the page suggests moves (waiver adds/drops, start/sit swaps).
// OFF: you still see every warning and all the data (scores, roster,
// free agents...), just no suggestions, for people who'd rather make every
// call themselves. Fantasy football is meant to be fun; advice is optional.
//
// Same pattern as theme.ts: the choice is saved in localStorage so it
// survives a reload. Default: ON.
import { useEffect, useState } from "react";

const STORAGE_KEY = "ff-advice";

// Saved choice, or ON if there isn't one.
function initialAdvice(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true; // storage unavailable (some private modes): default ON
  }
}

// Returns [is advice on?, function to turn it on/off]. Like useState, but remembered.
export function useAdvice(): [boolean, (on: boolean) => void] {
  const [advice, setAdvice] = useState<boolean>(initialAdvice);

  // Whenever it changes, remember it. (Unlike the theme, nothing on <html>
  // needs updating: components that show advice simply check the value.)
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, advice ? "on" : "off");
    } catch {
      // Can't save: the switch still works for this visit.
    }
  }, [advice]);

  return [advice, setAdvice];
}
