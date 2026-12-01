import { createSupabaseServerClient } from "../lib/supabase/server";
import { requireDetailEngineUser } from "../lib/auth";
import { SalesStartClient } from "./SalesStartClient";

export async function SalesStartPage({ returnTo = "/start", proposal = {} }: { returnTo?: string; proposal?: Record<string,string|string[]|undefined> }) {
  const user = await requireDetailEngineUser(returnTo);

  const presentations = user ? (await (await createSupabaseServerClient()).from("sales_presentation_assets").select("client_id,title").eq("path","index.html").not("title","is",null).order("title")).data ?? [] : [];
  const selected = presentations.find(p=>p.client_id===proposal.presentation);
  const number = (key:string, max:number, whole=true) => {
    const raw=proposal[key]; if(typeof raw!=="string" || !/^\d+(\.\d{1,2})?$/.test(raw))return null;
    const n=Number(raw);return n>0 && n<=max && (!whole || Number.isInteger(n))?n:null;
  };
  const setup=number("setup",100000), management=number("management",100000), daily=number("daily",100000,false), goal=number("goal",1000000);
  const terms=selected && setup && management && daily && goal ? {name:selected.title,setup,management,daily,goal}:undefined;
  return (
    <SalesStartClient
      proposal={terms}
      presentations={presentations}
      staffName={user?.name || "DetailEngine team"}
      staffEmail={user?.email || ""}
      stripePublishableKey={process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || ""}
    />
  );
}
