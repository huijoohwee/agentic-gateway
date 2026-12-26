FROM node:22.24.0-alpine3.25 AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund

FROM node:22.24.0-alpine3.25
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080
WORKDIR /app
COPY --from=deps /app/node_modules/@agentic-base ./node_modules/@agentic-base
COPY --from=deps /app/node_modules/agentic-design-system ./node_modules/agentic-design-system
COPY --from=deps /app/node_modules/agentic-os ./node_modules/agentic-os
COPY package.json server.json server.mjs resolver.mjs presets.mjs references.mjs provider-profiles.mjs ./
COPY integration-catalog.mjs ./
COPY plugins/agentic-gateway/plugin.json ./plugins/agentic-gateway/plugin.json
COPY catalog ./catalog
COPY connectors ./connectors
COPY mcp ./mcp
COPY references ./references
COPY skills ./skills
COPY transfer ./transfer
COPY vendor ./vendor
COPY tools/gateway-http.mjs tools/gateway-reference-page.mjs tools/reference-catalog.mjs tools/reference-view.css tools/reference-view.mjs ./tools/
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 8080) + '/healthz').then(r => { if (!r.ok) process.exit(1); }).catch(() => process.exit(1))"]
CMD ["node", "server.mjs"]
