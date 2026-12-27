"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { isGame } from "@/lib/constants";
import type { Game } from "@/lib/types";

const STORAGE_KEY = "exile-board-game";

interface GameState {
  game: Game;
  setGame: (g: Game) => void;
}

const GameCtx = createContext<GameState>({ game: "poe2", setGame: () => {} });

export function useGame(): GameState {
  return useContext(GameCtx);
}

/**
 * Single source of truth for which game the site is showing.
 * Priority on load: ?game= in URL > localStorage > poe2.
 * Switching updates URL (on board/new pages), localStorage, and all consumers.
 */
export function GameProvider({ children }: { children: ReactNode }) {
  const [game, setGameState] = useState<Game>("poe2");
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get("game");
    const stored = window.localStorage.getItem(STORAGE_KEY);
    const initial = isGame(fromUrl) ? fromUrl : isGame(stored) ? stored : "poe2";
    setGameState(initial);
  }, []);

  const setGame = useCallback(
    (g: Game) => {
      setGameState(g);
      try {
        window.localStorage.setItem(STORAGE_KEY, g);
      } catch {
        /* private mode etc. — URL still carries it */
      }
      if (pathname === "/" || pathname === "/new") {
        const params = new URLSearchParams(window.location.search);
        params.set("game", g);
        router.replace(`${pathname}?${params.toString()}`, { scroll: false });
      } else {
        // From a post/admin/etc. page, switching game goes to that game's board.
        router.push(`/?game=${g}`);
      }
    },
    [pathname, router],
  );

  return <GameCtx.Provider value={{ game, setGame }}>{children}</GameCtx.Provider>;
}
