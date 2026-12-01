@echo off
cd /d "c:\Users\Asma\rag-chatbot"
git config user.email "khalilmhiri64@gmail.com"
git config user.name "khalilmhiri64"
git add .
git commit -m "first commit"
git branch -M main
git remote add origin https://github.com/khalilmhiri64/IA-Chatbot.git
git push -u origin main
pause
