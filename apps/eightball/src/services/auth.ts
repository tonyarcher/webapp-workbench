import type { AuthSession, Software } from '../types';
import { loginLemmy } from './lemmy';
import type { LoginResult } from './lemmy';
import { loginPiefed } from './piefed';

/**
 * Logs into the current instance's software and returns a session to persist.
 * The password is sent once over HTTPS and never stored anywhere.
 */
export async function login(
    instance: string,
    software: Software,
    usernameOrEmail: string,
    password: string,
    totpToken?: string,
): Promise<AuthSession> {
    if (software === 'mastodon') {
        // Mastodon has no password login for third-party clients (B3):
        // sign-in goes through the fediverse-client OAuth flow instead.
        throw new Error(
            'This instance uses Mastodon sign-in in your browser instead of a password. Use the Mastodon sign-in button.',
        );
    }
    const result: LoginResult =
        software === 'piefed'
            ? await loginPiefed(instance, usernameOrEmail, password)
            : await loginLemmy(instance, usernameOrEmail, password, totpToken);
    return { jwt: result.jwt, username: result.username };
}
