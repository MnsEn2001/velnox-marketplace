import {PrimaryLoginMethods, usePrimaryLoginMethod} from "@/components/shop/PrimaryLoginMethods";
import {PersonalizationSettings} from "@/components/shop/PrimaryPersonalization";
import PrimarySessionManagement from "@/components/shop/PrimarySessionManagement";
import PrimaryPasswordChange from "@/components/shop/PrimaryPasswordChange";
import { ShopFooter } from "@/components/shop/ShopFooter";
import { ShopHeader } from "@/components/shop/ShopHeader";
import { ProfileImageUpload } from "@/components/shop/ProfileImageUpload";
import { useLanguage } from "@/lib/i18n";
import { Button } from "@velnox/shared/components/ui/button";
import { Input } from "@velnox/shared/components/ui/input";
import { Label } from "@velnox/shared/components/ui/label";
import { Skeleton } from "@velnox/shared/components/ui/skeleton";
import { api } from "@velnox/shared/lib/api-routes";
import { useAction } from "@velnox/shared/lib/api-routes";
import { AvatarImage } from "@velnox/shared/components/ui/avatar-image";
import { CoverImage } from "@velnox/shared/components/ui/cover-image";
import {
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  Camera,
  Loader2,
  Mail,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { useEffect, useState } from "react";
import {useAuth} from "@velnox/shared/hooks/use-auth";
import { Link, useLocation } from "react-router";
import { toast } from "@velnox/shared/lib/flash-toast";

interface ProfileData {
  name: string | null;
  email: string | null;
  phone: string | null;
  avatarUrl: string | null;
  coverUrl: string | null;
  memberSince: number | null;
}

export default function ShopAccount() {
  const {user}=useAuth();
  return <ShopAccountOwner key={user?.id??"guest"} expectedOwner={user?.accountType==="marketplace"?user.id:undefined}/>;
}
function ShopAccountOwner({expectedOwner}:{expectedOwner?:string}) {
  const { t,lang } = useLanguage();
  const location=useLocation();
  const {method:loginMethod,retry:retryLoginMethod}=usePrimaryLoginMethod(expectedOwner);
  const myProfile = useAction(api.customer.myProfile);
  const updateProfile = useAction(api.customer.updateProfileAction);

  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadCount,setReloadCount]=useState(0);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [coverUploading, setCoverUploading] = useState(false);
  // Version timestamps for cache-busting after upload
  const [avatarVersion, setAvatarVersion] = useState<number>(0);
  const [coverVersion, setCoverVersion] = useState<number>(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);setProfile(null);
    myProfile(expectedOwner?{expectedOwner}:undefined)
      .then((res) => {
        if (!alive) return;
        const data = res as {
          name: string | null;
          email: string | null;
          phone: string | null;
          avatarUrl: string | null;
          coverUrl: string | null;
          memberSince: number;
        };
        if(!data||typeof data!=="object"||typeof data.email!=="string"||!data.email)throw new Error("Profile unavailable");
        setProfile({
          name: data.name,
          email: data.email,
          phone: data.phone,
          avatarUrl: data.avatarUrl ?? null,
          coverUrl: data.coverUrl ?? null,
          memberSince: data.memberSince ?? null,
        });
        setName(data.name ?? "");
        setPhone(data.phone ?? "");
      })
      .catch((err) => {
        console.error("Load profile error:", err);
        if (alive) setProfile(null);
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [myProfile,expectedOwner,reloadCount]);

  useEffect(()=>{if(loginMethod.kind==="changed"){setProfile(null);setName("");setPhone("");}},[loginMethod.kind]);

  useEffect(()=>{if(loading||!profile||!location.hash)return;const id=location.hash.slice(1);if(!["login-methods","password","sessions","personalization"].includes(id))return;const frame=requestAnimationFrame(()=>document.getElementById(id)?.scrollIntoView({block:"start"}));return()=>cancelAnimationFrame(frame);},[loading,profile,location.hash,loginMethod.kind]);

  const dirty = name.trim() !== (profile?.name ?? "") || phone.trim() !== (profile?.phone ?? "");

  const handleSave = async () => {
    if(!profile||loading||saving)return;
    const trimmedName = name.trim();
    if (trimmedName.length < 2 || trimmedName.length > 80) {
      toast.error(t("account.nameError"));
      return;
    }
    if (phone.trim() && !/^[0-9+\-\s()]{6,20}$/.test(phone.trim())) {
      toast.error(t("account.phoneError"));
      return;
    }
    setSaving(true);
    try {
      const res = (await updateProfile({
        expectedOwner,
        name: trimmedName !== (profile?.name ?? "") ? trimmedName : undefined,
        phone: phone.trim() !== (profile?.phone ?? "") ? phone.trim() : undefined,
      })) as {
        name: string | null;
        phone: string | null;
        memberSince: number;
      };
      setProfile({
        name: res.name,
        email: profile?.email ?? null,
        phone: res.phone,
        avatarUrl: profile?.avatarUrl ?? null,
        coverUrl: profile?.coverUrl ?? null,
        memberSince: res.memberSince ?? profile?.memberSince ?? null,
      });
      setName(res.name ?? "");
      setPhone(res.phone ?? "");
      toast.success(t("account.saveSuccess"));
    } catch (err) {
      console.error("Update profile error:", err);
      toast.error(err instanceof Error ? err.message : t("account.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarUploaded = (url: string) => {
    setProfile((prev) => (prev ? { ...prev, avatarUrl: url || prev.avatarUrl } : prev));
    setAvatarVersion(Date.now());
    toast.success(t("profile.avatarUpdated"));
  };

  const handleCoverUploaded = (url: string) => {
    setProfile((prev) => (prev ? { ...prev, coverUrl: url || prev.coverUrl } : prev));
    setCoverVersion(Date.now());
    toast.success(t("profile.coverUpdated"));
  };

  const memberSince = profile?.memberSince
    ? new Intl.DateTimeFormat(lang==="th"?"th-TH":lang==="my"?"my-MM":"en-US", { day: "numeric", month: "long", year: "numeric" }).format(
        new Date(profile.memberSince),
      )
    : null;

  return (
    <div className="min-h-screen bg-background text-slate-900">
      <ShopHeader />

      <main className="mx-auto w-full max-w-xl px-4 py-8 sm:px-6 sm:py-10">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" className="size-11 shrink-0 text-slate-500" asChild>
            <Link to="/profile" aria-label={t("account.backToProfile")}>
              <ChevronLeft className="size-5" />
            </Link>
          </Button>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t("account.title")}</h1>
            <p className="mt-0.5 text-sm text-slate-500">{t("account.desc")}</p>
          </div>
        </div>

        {expectedOwner&&loginMethod.kind==="changed" ? <PrimaryLoginMethods method={loginMethod} retry={retryLoginMethod}/> : loading ? (
          <div className="mt-8 space-y-4">
            <Skeleton className="h-24 rounded-2xl" />
            <Skeleton className="h-64 rounded-2xl" />
          </div>
        ) : !profile ? (
          <section role="alert" className="mt-8 rounded-2xl border p-5 bg-white"><p className="text-sm text-slate-700">{lang==="th"?"อ่านข้อมูลบัญชีไม่ได้ กรุณาลองใหม่":lang==="my"?"အကောင့်အချက်အလက် မရနိုင်ပါ။ ထပ်ကြိုးစားပါ။":"Account details could not be loaded. Please try again."}</p><Button variant="outline" className="mt-3 min-h-11" onClick={()=>setReloadCount(n=>n+1)}>{lang==="th"?"ลองใหม่":lang==="my"?"ထပ်ကြိုးစားပါ":"Try again"}</Button></section>
        ) : (
          <>
            {/* ── Cover + Avatar section ────────────────────────────── */}
            <section className="mt-8 overflow-hidden rounded-3xl border border-slate-200 bg-white">
              {/* Cover image with upload button */}
              <div className="relative h-36 bg-gradient-to-r from-brand-deep via-brand to-brand-light sm:h-40">
                <CoverImage
                  src={profile?.coverUrl}
                  alt={t("profile.coverAlt", { name: profile?.name || "VelShop" })}
                  className="absolute inset-0 size-full object-cover"
                />

                <div className="absolute bottom-3 right-3">
                  <ProfileImageUpload
                    kind="cover" expectedOwner={expectedOwner}
                    onUploaded={handleCoverUploaded}
                    onUploadingChange={setCoverUploading}
                  >
                    <Camera className="size-3.5" />
                    {t("profile.changeCover")}
                  </ProfileImageUpload>
                </div>
              </div>

              {/* Avatar with upload button */}
              <div className="px-5 pb-5">
                <div className="relative -mt-12 flex w-fit">
                  <span
                    className={`flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-full border-4 border-white shadow-sm ${
                      profile?.avatarUrl
                        ? "bg-transparent"
                        : "bg-accent text-3xl font-bold text-brand"
                    }`}
                  >
                    <AvatarImage
                      src={profile?.avatarUrl}
                      alt={t("profile.avatarAlt", { name: profile?.name || "VelShop" })}
                      className="size-full object-cover"
                      fallback={<>{(profile?.name ?? "?").slice(0, 1).toUpperCase()}</>}
                    />
                  </span>

                  <span className="absolute -bottom-1 -right-1">
                    <ProfileImageUpload
                      kind="avatar" expectedOwner={expectedOwner}
                      onUploaded={handleAvatarUploaded}
                      onUploadingChange={setAvatarUploading}
                    >
                      <Camera className="size-3.5" />
                      <span className="hidden sm:inline">{t("profile.changeAvatar")}</span>
                    </ProfileImageUpload>
                  </span>
                </div>

                <div className="mt-4 flex items-center gap-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 truncate text-sm font-semibold text-slate-900">
                      <UserRound className="size-3.5 shrink-0 text-slate-400" />
                      {profile?.name ?? t("account.unnamed")}
                    </p>
                    <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-slate-400">
                      <Mail className="size-3 shrink-0" />
                      {profile?.email ?? "—"}
                    </p>
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
                  <span className="inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-2xs font-medium text-emerald-700">
                    <ShieldCheck className="size-3" />
                    {t("account.statusActive")}
                  </span>
                  {memberSince && (
                    <span className="inline-flex items-center gap-1 text-2xs text-slate-400">
                      <CalendarDays className="size-3" />
                      {t("account.memberSince", { date: memberSince })}
                    </span>
                  )}
                </div>
              </div>
            </section>

            {/* ── Editable profile (name + phone) ───────────────────── */}
            <section className="mt-4 rounded-3xl border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-bold text-slate-900">{t("account.editTitle")}</h2>
              <div className="mt-4 space-y-4">
                <div className="grid gap-2">
                  <Label htmlFor="acct-name">{t("account.name")}</Label>
                  <Input
                    id="acct-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t("account.namePlaceholder")}
                    className="h-11 rounded-md border-slate-200"
                    maxLength={80}
                    autoComplete="name"
                    disabled={saving}
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="acct-phone">{t("account.phone")}</Label>
                  <Input
                    id="acct-phone"
                    type="tel"
                    autoComplete="tel"
                    maxLength={20}
                    disabled={saving}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder={t("account.phonePlaceholder")}
                    className="h-11 rounded-md border-slate-200"
                  />
                  <p className="text-2xs text-slate-400">{t("account.phoneHint")}</p>
                </div>
                <div className="grid gap-2">
                  <Label>{t("account.email")}</Label>
                  <div className="min-h-11 min-w-0 break-all rounded-md border border-slate-100 bg-slate-50 px-3 py-2.5 text-sm text-slate-500">
                    {profile?.email ?? "—"}
                  </div>
                  <p className="text-2xs text-slate-400">{t("account.emailLocked")}</p>
                </div>
              </div>
              <Button
                className="mt-5 min-h-11 w-full gap-1.5 bg-slate-900 text-white hover:bg-slate-800"
                onClick={() => void handleSave()}
                disabled={saving || !dirty}
              >
                {saving ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
                {saving ? t("account.saving") : t("account.save")}
              </Button>
            </section>
            {expectedOwner&&<PrimaryLoginMethods method={loginMethod} retry={retryLoginMethod}/>}
            {expectedOwner&&loginMethod.kind==="google-only"&&<section id="password" className="mt-5 scroll-mt-24 rounded-2xl border bg-white p-4 sm:p-5" aria-label={lang==="th"?"ความปลอดภัยบัญชี":lang==="my"?"အကောင့်လုံခြုံရေး":"Account security"}>
              <h2 className="text-sm font-bold">{lang==="th"?"ความปลอดภัยบัญชี":lang==="my"?"အကောင့်လုံခြုံရေး":"Account security"}</h2>
              <p className="mt-2 text-sm text-slate-600">{lang==="th"?"บัญชี Google เท่านั้นยังไม่มีรหัสผ่าน Velnox ให้เปลี่ยน จัดการรหัสผ่านและการรักษาความปลอดภัยจากบัญชี Google ของคุณแทน":lang==="my"?"Google ဖြင့်သာ ဝင်ရောက်သော အကောင့်တွင် ပြောင်းရန် Velnox စကားဝှက်မရှိပါ။ Google အကောင့်တွင် လုံခြုံရေးကို စီမံပါ။":"A Google-only account has no Velnox password to change. Manage your password and security in your Google account instead."}</p>
            </section>}
            {expectedOwner&&["password","unknown"].includes(loginMethod.kind)&&<PrimaryPasswordChange key={expectedOwner} owner={expectedOwner}/>}
            {expectedOwner&&["password","google-only","unknown"].includes(loginMethod.kind)&&<PrimarySessionManagement key={"sessions:"+expectedOwner} owner={expectedOwner} passwordless={loginMethod.kind==="google-only"}/>}
            {expectedOwner&&<PersonalizationSettings key={"personalization:"+expectedOwner} owner={expectedOwner}/>}
          </>
        )}
      </main>

      <ShopFooter />
    </div>
  );
}
