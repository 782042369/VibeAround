import { useCallback, useEffect, useState } from "react";
import { Splash } from "./Splash";
import Onboarding from "./Onboarding";
import { Launcher } from "./Launcher";

// ---------------------------------------------------------------------------
// Routing + desktop app shell
// ---------------------------------------------------------------------------

function App() {
  const [route, setRoute] = useState(() => window.location.pathname);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const onPop = () => setRoute(window.location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => setReady(true), []);

  const returnHome = useCallback(() => {
    window.history.replaceState(null, "", "/");
    setRoute("/");
  }, []);

  const openCliOnboarding = useCallback(() => {
    window.history.pushState(null, "", "/onboarding");
    setRoute("/onboarding");
  }, []);

  if (!ready) {
    return <Splash visible />;
  }

  if (route === "/onboarding") {
    return <Onboarding onComplete={returnHome} onExit={returnHome} />;
  }

  return <Launcher onOpenCliOnboarding={openCliOnboarding} />;
}

export default App;
