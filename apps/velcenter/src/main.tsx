import { CenterFlashHost } from "@velnox/shared/lib/flash-toast";
import { OrderShipDialogHost } from "@/components/OrderShipDialog";
import { RequireRole } from "@velnox/shared/components/RequireRole";
import { LanguageProvider } from "@velnox/shared/lib/i18n";
import { RealtimeProvider } from "@velnox/shared/components/RealtimeProvider";
import {
  RootErrorBoundary,
  RouteSyncer,
  SiteSuspense,
} from "@velnox/shared/lib/app-shell";
import { siteBasename } from "@velnox/shared/lib/sites";
import { IdentityMerge } from "@velnox/shared/lib/track";
import { lazy, useLayoutEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router";
import "../../../packages/shared/src/index.css";
import { initMonitoring } from "@velnox/shared/lib/monitoring";

// Capture canonical owner-invitation entry links before optional monitoring,
// router or lazy page code can inspect the fragment. The same applies when a
// user opens another invitation in the already-open /auth tab.
function takeOwnerInvite():string|null{
  if(import.meta.env.VITE_PORTAL_QA_AUTH!=="1"||window.location.origin!=="https://velcenter.pages.dev"||
     !/^\/auth\/?$/.test(window.location.pathname)||!/^#owner-invite(?:=|$)/.test(window.location.hash))return null;
  const value=window.location.hash.slice("#owner-invite=".length);
  window.history.replaceState(window.history.state,"",window.location.pathname+window.location.search);
  return value;
}
let initialOwnerInvite:string|null=takeOwnerInvite();
const inviteListeners=new Set<(value:string)=>void>();
window.addEventListener("hashchange",()=>{
  const invite=takeOwnerInvite();if(invite===null)return;
  if(inviteListeners.size)for(const listener of inviteListeners)listener(invite);
  else initialOwnerInvite=invite;
});
if(initialOwnerInvite===null)initMonitoring();

const Center = lazy(() => import("@/pages/Center"));
const SharedAuthPage = lazy(() => import("@velnox/shared/pages/Auth"));
const CenterPortal = lazy(() => import("@/pages/CenterPortal"));
const CenterOwnerEnrollment = lazy(() => import("@velnox/shared/pages/CenterOwnerEnrollment"));

function AuthPage() {
  // A malformed invitation still reaches the explicit invalid-invite state,
  // never silently substitutes a staff login. Clear the bootstrap value only
  // after the lazy screen commits; React may restart an interrupted render.
  const canonical = import.meta.env.VITE_PORTAL_QA_AUTH === "1" && window.location.origin === "https://velcenter.pages.dev";
  const [ownerEnrollment,setOwnerEnrollment] = useState(() => initialOwnerInvite);
  useLayoutEffect(()=>{
    // A new fragment might arrive while the initial lazy screen suspends.
    if(initialOwnerInvite!==null){setOwnerEnrollment(initialOwnerInvite);initialOwnerInvite=null;}
    const listener=(value:string)=>setOwnerEnrollment(value);
    inviteListeners.add(listener);
    return()=>{inviteListeners.delete(listener);};
  },[]);
  if(canonical&&ownerEnrollment!==null)return <CenterOwnerEnrollment key={ownerEnrollment} token={ownerEnrollment}/>;
  return canonical ? <CenterPortal /> : <SharedAuthPage />;
}
const NotFound = lazy(() => import("@velnox/shared/pages/NotFound"));

createRoot(document.getElementById("root")!).render(
  <RootErrorBoundary>
    <LanguageProvider>
    <IdentityMerge />
    <BrowserRouter basename={siteBasename("velcenter")}>
      <RouteSyncer />
      <RealtimeProvider />
      <div className="site-app">
      <SiteSuspense>
        <Routes>
          <Route
            path="/"
            element={
              <RequireRole role="center">
                <Center />
              </RequireRole>
            }
          />
          <Route path="/auth" element={<AuthPage />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </SiteSuspense>
      </div>
    </BrowserRouter>
    {/* The fulfilment ship dialog: `packing → shipped` needs a carrier + tracking
        number, and the orders table cannot own the dialog (see the component). */}
    <OrderShipDialogHost />
    {/* ONE notification surface: every toast renders as the centred flash. */}
      <CenterFlashHost />

    </LanguageProvider>
  </RootErrorBoundary>,
);
