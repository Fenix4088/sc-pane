# Pull requests tab

The tab lists your repository's open pull requests and shows each one's files and diffs, source branch against target branch. It reads them with your host's own command-line tool, using the sign-in you give that tool. The plugin never asks for a password or token and never stores one.

## Connect your account

You do this once per host on each computer. Follow the section for the host your repository is on (`git remote -v` shows it): [GitHub](#github), [GitLab](#gitlab), [Bitbucket](#bitbucket) or [Azure DevOps](#azure-devops).

Then open the tab with `/sc-pane-prs`, or press ↻ if it is already open. If it says the tool is not found although you have just installed it, restart Claude.

### GitHub

1. Install the [GitHub CLI](https://cli.github.com):
   - macOS: `brew install gh`
   - Windows: `winget install --id GitHub.cli --source winget`
2. Sign in, and follow the steps in your browser:

   ```bash
   gh auth login
   ```

3. Check it: `gh auth status` names your account.

If `GH_TOKEN` or `GITHUB_TOKEN` is set in your environment, `gh` uses that token and refuses to sign you in. Remove the variable (on macOS it is often in `~/.zshrc`), restart Claude, then do step 2. If the token is valid and can read the repository, you can keep it and skip step 2.

For GitHub Enterprise, sign in with `gh auth login --hostname git.example.ie`, then [name the server](configuration.md#pullrequests-servers-of-your-own) in your own `sc-pane.json`.

### GitLab

1. Install the [GitLab CLI](https://docs.gitlab.com/cli/):
   - macOS and Linux: `brew install glab`
   - Windows: `winget install glab.glab`
2. Sign in, and answer the questions it asks:

   ```bash
   glab auth login
   ```

3. Check it: `glab auth status` names your account.

If `GITLAB_TOKEN`, `GITLAB_ACCESS_TOKEN` or `OAUTH_TOKEN` is set in your environment, `glab` uses that token instead of your sign-in.

For a GitLab server of your own, sign in with `glab auth login --hostname git.example.ie`, then [name the server](configuration.md#pullrequests-servers-of-your-own) in your own `sc-pane.json`.

### Bitbucket

Bitbucket Cloud needs both your Atlassian sign-in and a Bitbucket token, which the tool stores for you.

1. Install Atlassian's [Teamwork Graph CLI](https://developer.atlassian.com/cloud/twg-cli/getting-started/installation/) (`twg`) from its installation page.
2. Sign in to Atlassian in your browser:

   ```bash
   twg login
   ```

3. Add the Bitbucket token:

   ```bash
   twg setup bitbucket
   ```

   It opens Atlassian's token page, which may have every permission selected. The tab only reads, so keep these three: `read:user:bitbucket`, `read:repository:bitbucket` and `read:pullrequest:bitbucket`. Create the token, copy it, and go back to the terminal to confirm.
4. Check it: run `twg doctor` and look under **Bitbucket connectivity**.

The token expires on the date set when you create it; the page suggests 30 days. To replace it, run `twg setup bitbucket --force`.

### Azure DevOps

1. Install the [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli):
   - macOS: `brew install azure-cli`
   - Windows: `winget install --exact --id Microsoft.AzureCLI`
2. Add its Azure DevOps extension:

   ```bash
   az extension add --name azure-devops
   ```

3. Sign in with the account you use for Azure DevOps:

   ```bash
   az login
   ```

4. Check it: `az account show` names your account.

If `az login` says no subscriptions were found, your account has Azure DevOps but no Azure subscription. Run `az login --allow-no-subscriptions` instead.

### Several hosts or accounts

**Different hosts.** Sign in to each one. The tab picks the tool from each repository's remote, so a GitHub repository and a Bitbucket repository work side by side. When one repository has remotes on two hosts, or two different repositories on one host, a dropdown at the top of the tab chooses between them.

**Two GitHub accounts.** `gh` uses one active account at a time. Switch with `gh auth switch`, then press ↻.

**SSH nicknames.** A remote such as `git@github-work:team/app.git`, where `github-work` comes from your SSH settings, needs no set-up: the tab asks `ssh` which server it stands for.

## What it supports

| | GitHub | GitLab | Bitbucket | Azure DevOps |
|---|---|---|---|---|
| Cloud service | github.com | gitlab.com | bitbucket.org | dev.azure.com, visualstudio.com |
| Your own server | GitHub Enterprise | Self-managed GitLab | No (Data Center) | No (Server) |
| List, description, reviews | Yes | Yes | Yes | Yes |
| Checks shown | Checks and commit statuses | The latest pipeline | Build statuses | Branch policies |
| Leaves **Waiting for your review** | When you review | When you are no longer a reviewer | When you are no longer a reviewer | When you vote |
| Files and diffs | Yes | Yes | Yes | Yes |
| Files and diffs from a fork | Yes | Yes | No, details only | No, details only |

GitHub support has been checked against real pull requests. Support for GitLab, Bitbucket and Azure DevOps follows their tools' documentation and has not been tried on a real project yet. If something looks wrong there, please open an issue.

**The list** shows open pull requests, drafts included, in four sections: this branch, waiting for your review, yours, and other open ones. It reads up to 100 and shows up to 50 in a section.

**An open pull request** shows its title, author, age and branches, one line for reviews and one for checks, its description, and its changed files with the lines added and removed. **Open in browser** opens its page on the host.

**A file** shows its diff, which holds only what the source branch added since it left the target branch. `[` and `]` step through the files and `b` goes back. A very long diff is cut at 60,000 characters.

**It only reads.** You can't create, approve, comment on, merge or check out a pull request from the tab, and it does not show comments or the list of commits.

**It refreshes** when you open the tab or press ↻ and, while the tab is showing, after you push from the pane and after each Claude turn. It never asks the host on a timer.

Files and diffs come from git, with the access you already use to fetch. A commit you don't have is fetched without moving any of your branches.

## If something is missing

| The tab says | What to do |
|---|---|
| "… not found" | Install the tool named, then restart Claude. |
| "Azure DevOps extension not found" | Run `az extension add --name azure-devops`. |
| "Not signed in to …" | Run the sign-in command shown. If the tab names a token in your environment, remove that first and restart Claude. |
| "Which host is …?" | The server is not one the tab knows. If it runs GitHub Enterprise or GitLab, [name it](configuration.md#pullrequests-servers-of-your-own) in your own `sc-pane.json`. |
| "No remote to read pull requests from" | The repository has no remote on a server. Add one with `git remote add`. |
| "Could not read the pull requests" | The tool's own reason is under it. If the repository can't be found, check that the account you signed in with can open it. |
| "The source is a fork: its files can't be read here." | Press **Open in browser** to see them on the host. |
