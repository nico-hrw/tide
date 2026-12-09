# Tide MCP Server

Model Context Protocol (MCP) server for the Tide External API (`https://hrw.rocks/api/v1`).

## Setup

```bash
cd mcp
npm install
npm run build
```

## Environment Variables

- `TIDE_API_TOKEN` (required): Personal Access Token (`tide_pat_...`)
- `TIDE_API_URL` (optional): Base API URL (default: `https://hrw.rocks/api/v1`)

## Claude Desktop Configuration

```json
{
  "mcpServers": {
    "tide": {
      "command": "node",
      "args": ["C:/Users/nicoh/projects/tide/mcp/dist/index.js"],
      "env": {
        "TIDE_API_TOKEN": "tide_pat_YOUR_TOKEN"
      }
    }
  }
}
```

## Covered Tools (33)

- **Token Info:** `tide_me`
- **Notes:** `tide_list_notes`, `tide_get_note`, `tide_create_note`, `tide_update_note`, `tide_delete_note`
- **Events:** `tide_list_events`, `tide_get_event`, `tide_create_event`, `tide_update_event`, `tide_delete_event`
- **Todos:** `tide_list_todos`, `tide_get_todo`, `tide_create_todo`, `tide_update_todo`, `tide_delete_todo`
- **Folders:** `tide_list_folders`, `tide_get_folder`, `tide_create_folder`, `tide_update_folder`, `tide_delete_folder`
- **Tags:** `tide_list_tags`, `tide_get_tag`, `tide_create_tag`, `tide_update_tag`, `tide_delete_tag`
- **Workspaces:** `tide_list_workspaces`, `tide_create_workspace`, `tide_update_workspace`, `tide_set_active_workspaces`, `tide_delete_workspace`
- **Settings:** `tide_get_settings`, `tide_update_settings`
