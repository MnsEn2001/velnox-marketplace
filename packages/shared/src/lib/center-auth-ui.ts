// Normalize a pasted authenticator code without truncating or guessing digits.
// The server still verifies the exact six ASCII digits, time window and replay.
export function pastedCenterTotp(text:string):string|null {
  const compact=text.trim().replace(/[\s-]/g,"");
  return /^\d{6}$/.test(compact)?compact:null;
}
