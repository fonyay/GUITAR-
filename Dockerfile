FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt cloud-requirements.txt ./
RUN pip install --no-cache-dir -r cloud-requirements.txt && useradd -m -u 10001 fretwave && mkdir .jobs && chown fretwave .jobs
COPY cloud.py converter.py cloud_worker.py cloud.html demo.mkv ./
COPY studio/ studio/
RUN chmod -R a+rX /app && chmod 700 .jobs
USER fretwave
ENV PORT=3000 PYTHONDONTWRITEBYTECODE=1
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD python -c "import os,urllib.request;urllib.request.urlopen('http://127.0.0.1:'+os.environ['PORT']+'/health',timeout=4)"
CMD ["python","cloud.py"]
