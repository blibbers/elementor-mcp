#!/usr/bin/env node

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import dotenv from "dotenv";

dotenv.config();

class WordPressElementorServer {
  constructor() {
    this.server = new Server(
      {
        name: "wordpress-elementor-mcp",
        version: "1.0.0",
      },
      {
        capabilities: {
          tools: {},
        },
      }
    );

    this.sites = this.loadSiteConfigs();
    this.setupHandlers();
  }

  loadSiteConfigs() {
    const sites = [];
    let i = 1;

    while (process.env[`WP_SITE_${i}_URL`]) {
      sites.push({
        id: `site${i}`,
        url: process.env[`WP_SITE_${i}_URL`],
        username: process.env[`WP_SITE_${i}_USERNAME`],
        appPassword: process.env[`WP_SITE_${i}_APP_PASSWORD`],
      });
      i++;
    }

    if (sites.length === 0) {
      console.error("No WordPress sites configured. Please set up .env file.");
      process.exit(1);
    }

    return sites;
  }

  async makeWordPressRequest(siteId, endpoint, method = "GET", body = null) {
    const site = this.sites.find(s => s.id === siteId);
    if (!site) {
      throw new Error(`Site ${siteId} not found`);
    }

    const url = `${site.url}/wp-json/wp/v2/${endpoint}`;
    const auth = Buffer.from(`${site.username}:${site.appPassword}`).toString('base64');

    const options = {
      method,
      headers: {
        'Authorization': `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
    };

    if (body) {
      options.body = JSON.stringify(body);
    }

    const response = await fetch(url, options);

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`WordPress API error: ${response.status} - ${errorText}`);
    }

    return await response.json();
  }

  setupHandlers() {
    this.server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [
        {
          name: "list_sites",
          description: "List all configured WordPress sites",
          inputSchema: {
            type: "object",
            properties: {},
          },
        },
        {
          name: "list_pages",
          description: "List all pages from a WordPress site (including Elementor pages)",
          inputSchema: {
            type: "object",
            properties: {
              site_id: {
                type: "string",
                description: "Site ID (e.g., 'site1', 'site2')",
              },
              per_page: {
                type: "number",
                description: "Number of pages to retrieve (default: 10, max: 100)",
                default: 10,
              },
              search: {
                type: "string",
                description: "Search term to filter pages",
              },
            },
            required: ["site_id"],
          },
        },
        {
          name: "get_page",
          description: "Get details of a specific page including Elementor data",
          inputSchema: {
            type: "object",
            properties: {
              site_id: {
                type: "string",
                description: "Site ID (e.g., 'site1', 'site2')",
              },
              page_id: {
                type: "number",
                description: "WordPress page ID",
              },
            },
            required: ["site_id", "page_id"],
          },
        },
        {
          name: "create_page",
          description: "Create a new WordPress page with Elementor",
          inputSchema: {
            type: "object",
            properties: {
              site_id: {
                type: "string",
                description: "Site ID (e.g., 'site1', 'site2')",
              },
              title: {
                type: "string",
                description: "Page title",
              },
              status: {
                type: "string",
                description: "Page status (publish, draft, pending, private)",
                default: "draft",
              },
              elementor_data: {
                type: "string",
                description: "Elementor JSON data (optional)",
              },
            },
            required: ["site_id", "title"],
          },
        },
        {
          name: "update_page",
          description: "Update an existing WordPress page",
          inputSchema: {
            type: "object",
            properties: {
              site_id: {
                type: "string",
                description: "Site ID (e.g., 'site1', 'site2')",
              },
              page_id: {
                type: "number",
                description: "WordPress page ID",
              },
              title: {
                type: "string",
                description: "New page title (optional)",
              },
              status: {
                type: "string",
                description: "Page status (optional)",
              },
              elementor_data: {
                type: "string",
                description: "Elementor JSON data (optional)",
              },
            },
            required: ["site_id", "page_id"],
          },
        },
        {
          name: "get_elementor_data",
          description: "Get Elementor-specific data and metadata for a page",
          inputSchema: {
            type: "object",
            properties: {
              site_id: {
                type: "string",
                description: "Site ID (e.g., 'site1', 'site2')",
              },
              page_id: {
                type: "number",
                description: "WordPress page ID",
              },
            },
            required: ["site_id", "page_id"],
          },
        },
      ],
    }));

    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const { name, arguments: args } = request.params;

      try {
        switch (name) {
          case "list_sites":
            return {
              content: [
                {
                  type: "text",
                  text: JSON.stringify(
                    this.sites.map(s => ({
                      id: s.id,
                      url: s.url,
                      username: s.username,
                    })),
                    null,
                    2
                  ),
                },
              ],
            };

          case "list_pages": {
            let endpoint = `pages?per_page=${args.per_page || 10}`;
            if (args.search) {
              endpoint += `&search=${encodeURIComponent(args.search)}`;
            }

            const pages = await this.makeWordPressRequest(args.site_id, endpoint);

            return {
              content: [
                {
                  type: "text",
                  text: JSON.stringify(
                    pages.map(p => ({
                      id: p.id,
                      title: p.title.rendered,
                      status: p.status,
                      modified: p.modified,
                      link: p.link,
                    })),
                    null,
                    2
                  ),
                },
              ],
            };
          }

          case "get_page": {
            const page = await this.makeWordPressRequest(
              args.site_id,
              `pages/${args.page_id}`
            );

            return {
              content: [
                {
                  type: "text",
                  text: JSON.stringify(page, null, 2),
                },
              ],
            };
          }

          case "create_page": {
            const body = {
              title: args.title,
              status: args.status || "draft",
              meta: {},
            };

            if (args.elementor_data) {
              body.meta._elementor_data = args.elementor_data;
              body.meta._elementor_edit_mode = "builder";
            }

            const page = await this.makeWordPressRequest(
              args.site_id,
              "pages",
              "POST",
              body
            );

            return {
              content: [
                {
                  type: "text",
                  text: `Page created successfully!\n\n${JSON.stringify(
                    {
                      id: page.id,
                      title: page.title.rendered,
                      status: page.status,
                      link: page.link,
                    },
                    null,
                    2
                  )}`,
                },
              ],
            };
          }

          case "update_page": {
            const body = {};

            if (args.title) body.title = args.title;
            if (args.status) body.status = args.status;

            if (args.elementor_data) {
              body.meta = {
                _elementor_data: args.elementor_data,
                _elementor_edit_mode: "builder",
              };
            }

            const page = await this.makeWordPressRequest(
              args.site_id,
              `pages/${args.page_id}`,
              "POST",
              body
            );

            return {
              content: [
                {
                  type: "text",
                  text: `Page updated successfully!\n\n${JSON.stringify(
                    {
                      id: page.id,
                      title: page.title.rendered,
                      status: page.status,
                      link: page.link,
                    },
                    null,
                    2
                  )}`,
                },
              ],
            };
          }

          case "get_elementor_data": {
            const page = await this.makeWordPressRequest(
              args.site_id,
              `pages/${args.page_id}`
            );

            const elementorData = {
              page_id: page.id,
              title: page.title.rendered,
              elementor_data: page.meta?._elementor_data || null,
              elementor_edit_mode: page.meta?._elementor_edit_mode || null,
              elementor_version: page.meta?._elementor_version || null,
              elementor_template_type: page.meta?._elementor_template_type || null,
            };

            return {
              content: [
                {
                  type: "text",
                  text: JSON.stringify(elementorData, null, 2),
                },
              ],
            };
          }

          default:
            throw new Error(`Unknown tool: ${name}`);
        }
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `Error: ${error.message}`,
            },
          ],
          isError: true,
        };
      }
    });
  }

  async run() {
    const transport = new StdioServerTransport();
    await this.server.connect(transport);
    console.error("WordPress Elementor MCP Server running on stdio");
  }
}

const server = new WordPressElementorServer();
server.run().catch(console.error);
