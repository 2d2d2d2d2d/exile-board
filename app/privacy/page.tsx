export default function PrivacyPage() {
  return (
    <article className="prose">
      <h1>Privacy</h1>
      <p className="muted">Placeholder — replace with a real policy before public launch.</p>
      <p>
        Exile Board stores the minimum needed to run a one-account-one-vote board: your Google
        or Reddit account id (and display name) when you sign in, your posts, your votes, and
        moderation records. We never see or store your Google, Reddit, or Path of Exile
        password — sign-in happens on the provider&apos;s own pages. If you create an
        email + password account, the email address and password are handled by our auth
        provider (Supabase), which also sends the confirmation email; we store only the
        resulting account id and your display name.
      </p>
      <p>
        When Path of Exile account linking becomes available, we will store your PoE account name
        and a server-side OAuth token used only to verify your identity (account:profile scope).
      </p>
      <p>
        We do not sell personal data. To request deletion of your account and posts, contact the
        site operator (add a contact email here before launch).
      </p>
    </article>
  );
}
