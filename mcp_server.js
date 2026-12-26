#!/usr/bin/env node
// ==========================================================================
// Sift - Zero-Dependency Read-Only MCP Server (stdio / JSON-RPC 2.0)
// Exposes ONLY read-only inspection & cleanup planning tools (NO deletion!)
// ==========================================================================

const readline = require('readline');
const { TOOL_DEFINITIONS, executeTool } = require('./tools');

const SERVER_INFO = {
    name: 'sift-storage-mcp',
    version: '1.0.0'
};

const PROTOCOL_VERSION = '2024-11-05';

function send(msg) {
    process.stdout.write(`${JSON.stringify(msg)}\n`);
}

function sendResult(id, result) {
    send({ jsonrpc: '2.0', id, result });
}

function sendError(id, code, message, data) {
    const err = { code, message };
    if (data !== undefined) err.data = data;
    send({ jsonrpc: '2.0', id, error: err });
}

async function handleRequest(req) {
    const { id, method, params } = req || {};
    if (!method || typeof method !== 'string') {
        if (id !== undefined) sendError(id, -32600, 'Invalid Request');
        return;
    }

    // 通知消息无需响应
    if (method.startsWith('notifications/')) {
        return;
    }

    try {
        switch (method) {
            case 'initialize':
                sendResult(id, {
                    protocolVersion: PROTOCOL_VERSION,
                    capabilities: {
                        tools: {}
                    },
                    serverInfo: SERVER_INFO
                });
                break;

            case 'ping':
                sendResult(id, {});
                break;

            case 'tools/list':
                sendResult(id, {
                    tools: TOOL_DEFINITIONS.map((t) => ({
                        name: t.name,
                        description: t.description,
                        inputSchema: t.inputSchema
                    }))
                });
                break;

            case 'tools/call': {
                const toolName = params && params.name;
                const toolArgs = (params && params.arguments) || {};
                if (!toolName || !TOOL_DEFINITIONS.some(t => t.name === toolName)) {
                    sendError(id, -32602, `Unknown or disallowed tool: ${toolName}`);
                    return;
                }
                try {
                    const data = await executeTool(toolName, toolArgs);
                    sendResult(id, {
                        content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
                        isError: false
                    });
                } catch (toolErr) {
                    sendResult(id, {
                        content: [{ type: 'text', text: `Tool error: ${toolErr.message}` }],
                        isError: true
                    });
                }
                break;
            }

            default:
                if (id !== undefined) {
                    sendError(id, -32601, `Method not found: ${method}`);
                }
                break;
        }
    } catch (e) {
        if (id !== undefined) {
            sendError(id, -32603, e.message || 'Internal error');
        }
    }
}

const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity
});

rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed;
    try {
        parsed = JSON.parse(trimmed);
    } catch {
        sendError(null, -32700, 'Parse error');
        return;
    }
    handleRequest(parsed);
});

process.on('SIGINT', () => process.exit(0));
process.on('SIGTERM', () => process.exit(0));
