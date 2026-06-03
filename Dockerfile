FROM ghcr.io/puppeteer/puppeteer:latest

# Beralih ke root untuk installasi tambahan (jika ada) dan mengubah ownership
USER root

# Setup working directory
WORKDIR /app

# Copy package.json dan install dependencies
COPY package*.json ./
RUN npm ci

# Copy seluruh file (pastikan .wwebjs_auth/ di-ignore di .dockerignore)
COPY . .

# Set permission agar user node/puppeteer bisa nulis ke folder
RUN chown -R pptruser:pptruser /app

# Beralih ke user pptruser (aman, non-root)
USER pptruser

# Expose port (untuk UptimeRobot / Render Web Service)
EXPOSE 3000

# Jalankan bot
CMD ["npm", "start"]
