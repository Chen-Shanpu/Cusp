ARG NODE_IMAGE=node:22-alpine
FROM ${NODE_IMAGE}
WORKDIR /opt/prism
COPY server ./server
COPY sample ./sample
COPY public ./public
COPY LICENSE THIRD_PARTY.txt ./
RUN mkdir -p /data && chown node:node /data && chmod 700 /data
USER node
ENV NODE_ENV=production PRISM_MODE=production PRISM_DATA=/data PRISM_PORT=8080
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --start-period=12s --retries=3 \
 CMD node -e "const http=require('node:http');http.get('http://127.0.0.1:8080/ready',{headers:{Host:new URL(process.env.PRISM_ORIGIN).host}},r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"
CMD ["node","server/main.mjs"]
