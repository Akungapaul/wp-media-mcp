#!/usr/bin/env node
import { z } from 'zod';
import {
  WordPressRestClient,
  WPCLIClient,
  logger,
  createMcpServer,
  startServer
} from '@akungapaul/wp-mcp-shared';

const restClient = new WordPressRestClient({
  url: process.env.WORDPRESS_URL,
  username: process.env.WORDPRESS_USERNAME,
  appPassword: process.env.WORDPRESS_APP_PASSWORD
});

const cliClient = new WPCLIClient({
  enabled: process.env.ENABLE_WP_CLI === 'true',
  wpCliPath: process.env.WP_CLI_PATH,
  wordPressPath: process.env.WORDPRESS_PATH,
  sshHost: process.env.SSH_HOST,
  sshPort: process.env.SSH_PORT,
  sshUser: process.env.SSH_USER,
  sshKeyPath: process.env.SSH_KEY_PATH
});

const tools = [
  {
    name: 'upload_media',
    description: 'Upload an image or file to the WordPress media library from a URL',
    inputSchema: z.object({
      source: z.string().describe('URL of the media to upload'),
      title: z.string().optional().describe('Media title'),
      alt_text: z.string().optional().describe('Image alt text for accessibility'),
      caption: z.string().optional().describe('Media caption'),
      description: z.string().optional().describe('Media description')
    }),
    handler: async (args) => {
      const response = await fetch(args.source);
      const buffer = await response.arrayBuffer();
      const filename = args.source.split('/').pop() || 'upload';
      const mimeType = response.headers.get('content-type') || 'application/octet-stream';

      const media = await restClient.uploadMedia(Buffer.from(buffer), filename, mimeType);

      if (args.alt_text || args.caption || args.description) {
        await restClient.updateMedia(media.id, {
          alt_text: args.alt_text,
          caption: args.caption,
          description: args.description
        });
      }

      return {
        content: [{ type: 'text', text: JSON.stringify({ success: true, media }, null, 2) }]
      };
    }
  },
  {
    name: 'get_media',
    description: 'Retrieve details of a media item by ID',
    inputSchema: z.object({
      id: z.number().describe('Media ID to retrieve')
    }),
    handler: async (args) => {
      const media = await restClient.getMediaItem(args.id);
      return {
        content: [{ type: 'text', text: JSON.stringify(media, null, 2) }]
      };
    }
  },
  {
    name: 'list_media',
    description: 'Browse the WordPress media library with filtering',
    inputSchema: z.object({
      per_page: z.number().default(20).describe('Number of items per page'),
      page: z.number().default(1).describe('Page number'),
      search: z.string().optional().describe('Search query'),
      media_type: z.enum(['image', 'video', 'audio', 'application']).optional().describe('Filter by media type'),
      mime_type: z.string().optional().describe('Filter by MIME type (e.g., image/jpeg)')
    }),
    handler: async (args) => {
      const media = await restClient.getMedia(args);
      return {
        content: [{ type: 'text', text: JSON.stringify({ count: media.length, media }, null, 2) }]
      };
    }
  },
  {
    name: 'update_media',
    description: 'Update media item metadata (title, alt text, caption, description)',
    inputSchema: z.object({
      id: z.number().describe('Media ID to update'),
      title: z.string().optional().describe('New title'),
      alt_text: z.string().optional().describe('New alt text'),
      caption: z.string().optional().describe('New caption'),
      description: z.string().optional().describe('New description')
    }),
    handler: async (args) => {
      const { id, ...data } = args;
      const media = await restClient.updateMedia(id, data);
      return {
        content: [{ type: 'text', text: JSON.stringify({ success: true, media }, null, 2) }]
      };
    }
  },
  {
    name: 'delete_media',
    description: 'Delete a media item from the library',
    inputSchema: z.object({
      id: z.number().describe('Media ID to delete'),
      force: z.boolean().default(true).describe('Permanently delete')
    }),
    handler: async (args) => {
      const result = await restClient.deleteMedia(args.id, args.force);
      return {
        content: [{ type: 'text', text: JSON.stringify({ success: true, deleted: args.id }, null, 2) }]
      };
    }
  },
  {
    name: 'regenerate_thumbnails',
    description: 'Regenerate thumbnails for media images (requires WP-CLI)',
    inputSchema: z.object({
      id: z.number().optional().describe('Specific media ID (regenerates all if not provided)')
    }),
    handler: async (args) => {
      if (!cliClient.enabled) {
        return {
          content: [{ type: 'text', text: JSON.stringify({ error: 'WP-CLI not enabled' }, null, 2) }],
          isError: true
        };
      }
      const result = await cliClient.regenerateThumbnails();
      return {
        content: [{ type: 'text', text: JSON.stringify({ success: true, result }, null, 2) }]
      };
    }
  },
  {
    name: 'bulk_media_operations',
    description: 'Perform bulk operations on multiple media items',
    inputSchema: z.object({
      media_ids: z.array(z.number()).describe('Array of media IDs'),
      action: z.enum(['delete', 'update_alt_text']).describe('Action to perform'),
      alt_text: z.string().optional().describe('Alt text to set (for update_alt_text action)')
    }),
    handler: async (args) => {
      const results = [];
      for (const id of args.media_ids) {
        if (args.action === 'delete') {
          await restClient.deleteMedia(id, true);
          results.push({ id, action: 'deleted' });
        } else if (args.action === 'update_alt_text' && args.alt_text) {
          await restClient.updateMedia(id, { alt_text: args.alt_text });
          results.push({ id, action: 'updated' });
        }
      }
      return {
        content: [{ type: 'text', text: JSON.stringify({ success: true, results }, null, 2) }]
      };
    }
  }
];

const server = createMcpServer('wp-media-mcp', '1.0.0', tools);
startServer(server);
logger.info('wp-media-mcp server started');
