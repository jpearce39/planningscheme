export type AppRole = "moderator" | "admin";

export interface CurrentUser {
  id: string;
  email: string | null;
  emailConfirmed: boolean;
  username: string;
  displayName: string;
  trustLevel: "new" | "trusted";
  accountStatus: "active" | "suspended" | "banned";
  suspendedUntil: Date | null;
  reputation: number;
  roles: AppRole[];
  isModerator: boolean;
  isAdmin: boolean;
}

export interface SignUpInput {
  email: string;
  password: string;
  username: string;
  displayName: string;
}

export type AuthResult = { ok: true; message?: string } | { ok: false; error: string };

export interface AuthProvider {
  readonly name: "supabase" | "local";
  getSessionUserId(): Promise<string | null>;
  signUp(input: SignUpInput): Promise<AuthResult>;
  signIn(email: string, password: string): Promise<AuthResult>;
  signOut(): Promise<void>;
  requestPasswordReset(email: string): Promise<AuthResult>;
  /** Local provider: token from the email. Supabase: uses the recovery session established by /auth/callback. */
  resetPassword(newPassword: string, token?: string): Promise<AuthResult>;
  verifyEmail(token: string): Promise<AuthResult>;
  resendVerification(email: string): Promise<AuthResult>;
}
