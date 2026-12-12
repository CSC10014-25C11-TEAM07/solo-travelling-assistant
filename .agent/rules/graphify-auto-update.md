---
trigger: always_on
---

# Knowledge Graph Auto-Update (`graphify`)

Whenever a task creates, modifies, or deletes repository source code or documentation files (excluding changes confined to `graphify-out/` or gitignored artifacts), update the workspace knowledge graph before concluding the task:

1. **Precondition**: Check that `graphify-out/graph.json` exists in the repository root. If it does not exist, skip automatic updates (do not run a full build unless the user asks).
2. **Run incremental update once per change batch**: After code edits are complete (and relevant tests pass), follow the `graphify` skill's `--update` workflow (`references/update.md`), equivalent to `/graphify . --update`. Do not run it after every individual edit call.
3. **Code-only fast path**: When only code files changed, use the deterministic AST-only incremental merge (`code_only: True`) with no LLM/subagent calls.
4. **Windows interpreter fallback**: Use `graphify-out/.graphify_python` to invoke Python. If it is missing, resolve the `python.exe` next to `Get-Command graphify`, and re-create `.graphify_root` with the repo root path.
5. **Tracked outputs only**: Only `graphify-out/graph.json`, `manifest.json`, `GRAPH_REPORT.md`, and `.graphify_labels.json` are tracked in Git. `.graphify_python`, `.graphify_root`, `cost.json`, `cache/`, and `graph.html` stay local and ignored.
6. **Never commit or push on your own**: Leave the refreshed graph files in the working tree and mention them in the summary. Commit/push them only when the user asks, alongside the related code change.
7. **Report briefly**: Summarize the graph diff (nodes/edges added or pruned) alongside task completion.
8. **Graphify Cloud stays separate**: The Graphify Cloud MCP (`https://api.graphify.com/mcp`) re-indexes automatically on GitHub pushes. Never try to sync it with the local graph.
