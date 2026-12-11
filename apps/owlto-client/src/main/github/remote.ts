export type GitHubRepository = { owner: string; name: string }

/** The repository behind a remote URL; null for anything not on github.com. */
export function parseGitHubRemote(remoteUrl: string): GitHubRepository | null {
  const match =
    /^(?:git@github\.com:|ssh:\/\/git@github\.com\/|https:\/\/(?:[^@/]+@)?github\.com\/)([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(
      remoteUrl.trim()
    )
  return match ? { owner: match[1], name: match[2] } : null
}
