"""Exercise real HTTP parsing and response serialization without opening sockets."""
import json
import tempfile
import unittest
from io import BytesIO
from pathlib import Path
from unittest.mock import patch

import app


class Request:
    def __init__(self, wire):
        self.stream = BytesIO(wire)
        self.response = BytesIO()

    def makefile(self, *args):
        return self.stream

    def sendall(self, data):
        self.response.write(data)


class ApiTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        for mock in (patch.object(app, 'DB', Path(folder.name) / 'reviews.db'),
                     patch.object(app.Handler, 'log_message'), patch.object(app, 'MODEL', 'test:3b')):
            mock.start()
            self.addCleanup(mock.stop)
        app.init_db()
        self.demo = dict(code=app.SAMPLE, language='python', mode='demo')

    def request(self, path='', data=None, expected=200, host='127.0.0.1:8000',
                origin='http://127.0.0.1:8000', mime='application/json'):
        body = b'' if data is None else json.dumps(data).encode()
        method = 'POST' if body else 'GET'
        request = Request((f'{method} /api/reviews{path} HTTP/1.0\r\nHost: {host}\r\n'
                           f'Origin: {origin}\r\nContent-Type: {mime}\r\n'
                           f'Content-Length: {len(body)}\r\n\r\n').encode() + body)
        app.Handler(request, ('127.0.0.1', 1234), None)
        headers, payload = request.response.getvalue().split(b'\r\n\r\n', 1)
        self.assertEqual(int(headers.split()[1]), expected, payload)
        return json.loads(payload)

    def test_saved_review_lifecycle(self):
        self.request('', self.demo, 201)
        self.request('/1/findings/0/status', {'status': 'dismissed'})
        self.request('/1/comments', {'body': '<example>'}, 201)
        app.init_db()
        self.assertEqual(len(self.request()), 1)
        saved = self.request('/1')
        self.assertEqual(saved['comments'][0]['body'], '<example>')
        self.assertEqual(saved['result']['findings'][0]['status'], 'dismissed')
        self.assertEqual(saved['result']['findings'][1]['status'], 'open')

    def test_old_schema_preserved(self):
        with app.closing(app.connect()) as db, db:
            db.execute('ALTER TABLE reviews RENAME TO unused')
            db.execute('CREATE TABLE reviews(id INTEGER PRIMARY KEY, code TEXT, result TEXT)')
            db.execute('INSERT INTO reviews VALUES(1,?,?)', ('old', json.dumps(app.demo_review())))
        app.init_db()
        saved = self.request('/1')
        self.assertEqual((saved['code'], saved['standards']), ('old', ''))

    def test_browser_boundaries(self):
        self.request(host='external.test', expected=403)
        self.request('', self.demo, 403, origin='https://external.test')
        self.request('', self.demo, 415, mime='text/plain')
        self.request('', {'code': 'x'*100001}, 413)

    def test_bad_submissions(self):
        for change in [dict(code=' '), dict(code='other'), dict(code='x'*12001),
                       dict(language=[]), dict(mode='remote'), dict(standards='x'*501)]:
            self.request('', {**self.demo, **change}, 400)
        self.assertEqual(self.request(), [])

    def test_missing_or_invalid_targets(self):
        self.request('/99/comments', {'body': 'ok'}, 404)
        self.request('/1/comments', {'body': ' '}, 400)
        self.request('/1/findings/0/status', {'status': 'maybe'}, 400)
        self.request('/1/findings/999/status', {'status': 'open'}, 404)
        self.request('/' + '9'*50, expected=404)

    def test_local_request_and_standards(self):
        response = {'message': {'content': json.dumps(app.demo_review())}}
        with patch.object(app.local_client, 'open', return_value=BytesIO(json.dumps(response).encode())) as send:
            self.request('', dict(code=app.SAMPLE, language='python', standards='Use hints'), 201)
            req = send.call_args.args[0]
            self.assertEqual(req.full_url, 'http://127.0.0.1:11434/api/chat')
            self.assertIn('Use hints', json.loads(req.data)['messages'][1]['content'])
        self.assertEqual(self.request('/1')['standards'], 'Use hints')

    def test_malformed_and_truncated_not_saved(self):
        for raw in (b'bad', b'{}', b'{"message":{"content":"bad"}}',
                    b'{"done_reason":"length"}', b'{"message":{"content":"{}"}}'):
            with patch.object(app.local_client, 'open', return_value=BytesIO(raw)):
                self.request('', dict(code='x', language='python'), 400)
        self.assertEqual(self.request(), [])

    def test_busy_and_timeout(self):
        with app.MODEL_LOCK:
            self.request('', dict(code='x', language='python'), 503)
        with patch.object(app.local_client, 'open', side_effect=TimeoutError):
            self.request('', dict(code='x', language='python'), 503)
        self.assertEqual(self.request(), [])
