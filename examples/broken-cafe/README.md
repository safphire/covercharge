# Broken Café

A practice repo with the mistakes Cover Charge looks for. Nothing here is a real app.

## Run it

```bash
git clone https://github.com/your-username/broken-cafe.git
cd broken-cafe
cp .env.example .env
pip install -r requirements.txt
cd server
uvicorn app.main:app --reload
```

In a second terminal:

```bash
cd web
npm ci
npm run dev
```
