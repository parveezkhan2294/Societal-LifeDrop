import unittest, tempfile
from pathlib import Path
from app import create_app, today, ago

class LifeDropTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.app=create_app(Path(self.tmp.name)/'test.db',testing=True)
        self.client=self.app.test_client()
        self.csrf=self.client.get('/api/session').json['csrf']
    def tearDown(self): self.tmp.cleanup()
    def post(self,path,data):
        return self.client.post('/api'+path,json=data,headers={'X-CSRF-Token':self.csrf})
    def get(self,path): return self.client.get('/api'+path)
    def login(self):
        r=self.post('/login',{'username':'admin','password':'LifedropDemo!26'})
        self.assertEqual(r.status_code,200);self.csrf=r.json['csrf']
    def donor(self,**overrides):
        return dict({'name':'Demo Test','contact':'0000000011','group':'A+','city':'Bengaluru','consent':True,'willing':True},**overrides)
    def request_data(self,**overrides):
        return dict({'name':'Demo Test','contact':'0000000011','group':'A+','city':'Bengaluru','units':2},**overrides)
    def test_T01_register(self):
        self.assertEqual(self.post('/donors',self.donor()).status_code,201)
        self.assertEqual(len(self.get('/donors?group=A%2B&city=Bengaluru').json['items']),3)
    def test_T02_matching(self): self.assertEqual(len(self.get('/donors?group=O%2B&city=Bengaluru').json['items']),1)
    def test_T03_no_matches(self): self.assertEqual(self.get('/donors?group=AB-&city=Bengaluru').json['items'],[])
    def test_T04_available(self): self.assertTrue(any(x['status']=='Available' for x in self.get('/stock?group=A%2B&city=Bengaluru').json['items']))
    def test_T05_zero(self): self.assertTrue(any(x['status']=='Unavailable' for x in self.get('/stock?group=B%2B&city=Bengaluru').json['items']))
    def test_T06_unknown(self): self.assertTrue(any(x['status']=='Unknown' for x in self.get('/stock?group=A%2B&city=Bengaluru').json['items']))
    def test_T07_submit(self):
        r=self.post('/requests',self.request_data());self.assertEqual(r.status_code,201);self.assertEqual(r.json['status'],'Pending')
    def test_T08_track(self): self.assertEqual(self.get('/requests/LD-DEMO-007').json['item']['status'],'Under review')
    def test_T09_required(self): self.assertEqual(self.post('/donors',self.donor(name='')).status_code,400)
    def test_T10_invalid(self): self.assertEqual(self.post('/donors',self.donor(group='XYZ')).status_code,400)
    def test_T11_duplicate(self):
        self.post('/donors',self.donor());self.assertEqual(self.post('/donors',self.donor()).status_code,409)
    def test_T12_units(self):
        for n in [0,-1,1.5]:self.assertEqual(self.post('/requests',self.request_data(units=n)).status_code,400)
    def test_T13_unknown_id(self): self.assertEqual(self.get('/requests/LD-NOPE').status_code,404)
    def test_T14_login(self):self.assertEqual(self.post('/login',{'username':'admin','password':'wrong'}).status_code,401)
    def test_T15_role(self): self.assertEqual(self.post('/admin/stock/1',{}).status_code,403)
    def test_T16_sql(self):
        r=self.get("/donors?group=A%2B&city=Bengaluru%27%20OR%201%3D1--");self.assertEqual(r.json['items'],[])
        self.assertEqual(self.post('/login',{'username':"admin' OR 1=1--",'password':'x'}).status_code,401)
    def test_T17_shortage(self):
        self.login();a=self.get('/admin').json['alerts'];self.assertTrue(any(x['blood_group']=='O-' and x['usable_units']==1 for x in a))
    def test_T18_exact_min(self):
        self.login();r=self.post('/admin/stock/2',dict(units=3,minimum=3,expiry=ago(-7),reported=today()));self.assertEqual(r.status_code,200);self.assertFalse(any(x['id']==2 for x in self.get('/admin').json['alerts']))
    def test_T19_expiry(self):self.assertEqual(self.get('/stock?group=AB%2B&city=Bengaluru').json['items'][0]['usable_units'],0)
    def test_T20_stale(self):self.assertTrue(any(x['stale'] for x in self.get('/stock?group=A%2B&city=Bengaluru').json['items']))
    def test_T21_consent(self):
        self.login();self.post('/admin/donors/1',{'consent':False,'willing':True});self.assertEqual(len(self.get('/donors?group=A%2B&city=Bengaluru').json['items']),1)
    def test_T22_source(self):
        self.login();a=next(x for x in self.get('/admin').json['alerts'] if x['blood_group']=='O-');self.assertEqual(a['sources'][0]['name'],'Demo Campus East');self.assertEqual(a['sources'][0]['surplus'],4)
    def test_T23_status_history(self):
        self.login();self.assertEqual(self.post('/admin/requests/LD-DEMO-007',{'status':'Matched'}).status_code,200);self.assertEqual(self.get('/requests/LD-DEMO-007').json['item']['status'],'Matched');self.assertTrue(any(x['action']=='Request status → Matched' for x in self.get('/admin').json['logs']))
    def test_T24_unauthorized_stock(self):self.assertEqual(self.post('/admin/stock/2',dict(units=0)).status_code,403)
    def test_T25_reserve_proposal(self):
        self.login();a=next(x for x in self.get('/admin').json['alerts'] if x['blood_group']=='O-');source=a['sources'][0]
        self.assertEqual(self.post('/admin/transfers',{'receiving':a['id'],'offering':source['stock_id'],'units':5}).status_code,400)
        self.assertEqual(self.post('/admin/transfers',{'receiving':a['id'],'offering':source['stock_id'],'units':2}).status_code,201)
        self.assertEqual(self.post('/admin/transfers',{'receiving':a['id'],'offering':source['stock_id'],'units':2}).status_code,400)
        t=self.get('/admin').json['transfers'][0];self.assertEqual(self.post('/admin/transfers/'+str(t['id']),{'status':'Accepted'}).status_code,200)
        self.assertEqual(self.get('/admin').json['transfers'][0]['status'],'Accepted')
        self.assertEqual(next(x for x in self.get('/admin').json['stocks'] if x['id']==a['id'])['units'],1)
    def test_T26_csrf(self):self.assertEqual(self.client.post('/api/donors',json=self.donor()).status_code,403)
    def test_T27_transition(self):
        self.login();self.assertEqual(self.post('/admin/requests/LD-DEMO-008',{'status':'Closed'}).status_code,400)
    def test_T28_transfer_role(self):self.assertEqual(self.post('/admin/transfers',{'receiving':2,'offering':5,'units':2}).status_code,403)

    def test_stock_create_and_duplicate(self):
        report = dict(institution=1, group='AB-', units=6, minimum=3, expiry=ago(-7), reported=today())
        self.assertEqual(self.post('/admin/stock', report).status_code, 403)
        self.login()
        initial = self.get('/summary').json['available']
        self.assertEqual(self.post('/admin/stock', report).status_code, 201)
        self.assertEqual(self.post('/admin/stock', report).status_code, 409)
        self.assertEqual(self.get('/summary').json['available'], initial + 6)
        item, = self.get('/stock?group=AB-&city=Bengaluru').json['items']
        self.assertEqual(item['usable_units'], 6)
        self.assertEqual(item['name'], 'Demo Campus North')
        self.assertIn('Created stock', self.get('/admin').json['logs'][0]['action'])

    def test_stock_invalid_new_report(self):
        self.login()
        report = dict(institution=1, group='AB-', units=6, minimum=3, expiry=ago(-7), reported=today())
        before = self.get('/revision').json
        for field, value in [('units', -1), ('units', 1.2), ('units', 1001), ('institution', 999),
                             ('minimum', -1), ('group', 'invalid'), ('expiry', ago(1)), ('reported', ago(-1))]:
            with self.subTest(field=field, value=value):
                self.assertEqual(self.post('/admin/stock', {**report, field: value}).status_code, 400)
        self.assertEqual(self.get('/revision').json, before)

    def test_stock_conflict_and_alerts(self):
        self.login()
        item = next(r for r in self.get('/admin').json['stocks'] if r['id'] == 2)
        expected = {k:item[k] for k in ('units','minimum_units','expiry_date','reported_date')}
        report = dict(expected=expected, units=4, minimum=3, expiry=item['expiry_date'], reported=today())
        before = self.get('/revision').json
        self.assertEqual(self.post('/admin/stock/2', report).status_code, 200)
        after = self.get('/revision').json
        self.assertNotEqual(after, before)
        self.assertEqual(self.post('/admin/stock/2', {**report, 'units':8}).status_code, 409)
        self.assertEqual(self.get('/revision').json, after)
        self.assertFalse(any(r['id']==2 for r in self.get('/admin').json['alerts']))
        row = next(r for r in self.get('/stock?group=O-&city=Bengaluru').json['items'] if r['id']==2)
        self.assertEqual(row['units'], 4)

    def test_event_stream_sends_cursor_only(self):
        revision = self.get('/revision').json['revision']
        stream = self.client.get('/api/events', buffered=False)
        try:
            self.assertEqual(stream.mimetype, 'text/event-stream')
            self.assertEqual(next(iter(stream.response)).decode(), f'data: {revision}\n\n')
        finally:
            stream.close()

if __name__=='__main__': unittest.main(verbosity=2)
