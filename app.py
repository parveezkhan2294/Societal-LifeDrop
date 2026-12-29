"""LIFE DROP academic demonstration, using Flask and SQLite."""
from flask import Flask, render_template, request, jsonify, session, g
from werkzeug.security import generate_password_hash, check_password_hash
from pathlib import Path
from datetime import datetime, timezone, timedelta
import sqlite3, secrets, re, os
from threading import Condition
from flask import Response, stream_with_context

ROOT = Path(__file__).resolve().parent
GROUPS = ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-')
STATES = ('Pending', 'Under review', 'Matched', 'Closed')
DEMO_PASSWORD = 'LifedropDemo!26'
def today(): return datetime.now(timezone.utc).date().isoformat()
def ago(days): return (datetime.now(timezone.utc).date()-timedelta(days=days)).isoformat()
def now(): return datetime.now(timezone.utc).isoformat(timespec='seconds')
def create_app(database=None, testing=False):
    app = Flask(__name__)
    app.config.update(DATABASE=str(database or ROOT/'lifedrop.db'), SECRET_KEY=os.environ.get('LIFEDROP_SECRET') or secrets.token_hex(32),
                      SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE='Strict', TESTING=testing,
                      MAX_CONTENT_LENGTH=16384)
    def db():
        if 'db' not in g:
            g.db = sqlite3.connect(app.config['DATABASE'], timeout=5)
            g.db.row_factory = sqlite3.Row
            g.db.execute('PRAGMA foreign_keys=ON')
        return g.db
    @app.teardown_appcontext
    def close(_):
        if 'db' in g: g.db.close()
    def rows(sql, args=()): return [dict(r) for r in db().execute(sql, args)]
    def one(sql, args=()): return db().execute(sql,args).fetchone()
    def err(message, status=400): return jsonify(error=message),status
    def admin(): return session.get('role')=='admin'
    def audit(action,target): db().execute('INSERT INTO audit_log(user_id,action,target,created_at) VALUES(?,?,?,?)',(session.get('uid'),action,target,now()))
    def valid_contact(x): return bool(re.fullmatch(r'[0-9+() -]{7,20}',x or '')) and 7<=len(re.sub(r'\D','',x))<=15
    def data(): return request.get_json(silent=True) or {}
    def clean(v, size=80): return str(v or '').strip()[:size]
    def positive(v, allow_zero=False):
        try:
            if isinstance(v,bool) or not re.fullmatch(r'\d+',str(v)): return None
            n=int(v); return n if (0 if allow_zero else 1)<=n<=1000 else None
        except (ValueError,TypeError): return None
    def date_valid(v):
        try: return datetime.strptime(v,'%Y-%m-%d').date().isoformat()==v
        except (TypeError,ValueError): return False
    def stock_rows(group='',city=''):
        q="""SELECT i.id,i.blood_group,i.units,i.expiry_date,i.reported_date,
             b.id AS institution_id,b.name,b.city,b.verified,COALESCE(t.minimum_units,3) AS minimum_units
             FROM inventory i JOIN institutions b ON b.id=i.institution_id
             LEFT JOIN thresholds t ON t.institution_id=b.id AND t.blood_group=i.blood_group
             WHERE (?='' OR i.blood_group=?) AND (?='' OR LOWER(b.city)=LOWER(?))
             ORDER BY b.name,i.blood_group"""
        out=rows(q,(group,group,city,city))
        for r in out:
            r['usable_units']=r['units'] if r['expiry_date']>=today() else 0
            r['stale']=r['reported_date']<ago(1)
            r['status']='Unknown' if r['stale'] or not r['verified'] else ('Available' if r['usable_units']>0 else 'Unavailable')
            r['shortage']=bool(r['verified'] and not r['stale'] and r['usable_units']<r['minimum_units'])
        return out
    @app.before_request
    def check_write():
        if request.method in ('POST','PUT','PATCH','DELETE'):
            if not secrets.compare_digest(request.headers.get('X-CSRF-Token',''),session.get('csrf','missing')):
                return err('Session token expired. Refresh and try again.',403)
    @app.after_request
    def security(response):
        response.headers['X-Content-Type-Options']='nosniff'
        response.headers['X-Frame-Options']='DENY'
        response.headers['Referrer-Policy']='no-referrer'
        response.headers['Cache-Control']='no-store'
        return response
    changes = Condition()

    def revision():
        # A new UTC day can change expiry and freshness without a database write.
        return f"{today()}:{one('SELECT revision FROM live_state WHERE id=1')[0]}"

    def commit_change():
        db().execute('UPDATE live_state SET revision=revision+1 WHERE id=1')
        db().commit()
        with changes:
            changes.notify_all()

    @app.get('/api/revision')
    def current_revision():
        return jsonify(revision=revision())

    @app.get('/api/events')
    def events():
        # Only broadcast a cursor. Records still go through their authorized endpoints.
        @stream_with_context
        def stream():
            with changes:
                current = revision()
            while True:
                yield f"data: {current}\n\n"
                with changes:
                    # A heartbeat detects disconnected clients and other server processes.
                    if revision() == current:
                        changes.wait(timeout=4)
                    current = revision()
        return Response(stream(), mimetype='text/event-stream',
                        headers={'X-Accel-Buffering':'no'})

    @app.get('/')
    def index(): return render_template('index.html')
    @app.get('/api/session')
    def get_session():
        if not session.get('csrf'): session['csrf']=secrets.token_urlsafe(24)
        return jsonify(csrf=session['csrf'],admin=admin(),revision=revision())
    @app.get('/api/summary')
    def summary():
        stocks=stock_rows()
        return jsonify(donors=one('SELECT count(*) FROM donors WHERE consent=1 AND willing=1')[0],
                       institutions=one('SELECT count(*) FROM institutions WHERE verified=1')[0],
                       available=sum(r['usable_units'] for r in stocks if r['status']=='Available'),
                       open_requests=one("SELECT count(*) FROM requests WHERE status!='Closed'")[0],
                       alerts=sum(r['shortage'] for r in stocks))
    @app.get('/api/donors')
    def find_donors():
        group=request.args.get('group',''); city=clean(request.args.get('city'))
        if group not in GROUPS or not city: return err('Choose a blood group and enter a city.')
        return jsonify(items=rows("""SELECT id,name,city,blood_group,contact FROM donors
            WHERE blood_group=? AND LOWER(city)=LOWER(?) AND consent=1 AND willing=1 ORDER BY id""",(group,city)))
    @app.post('/api/donors')
    def register():
        d=data(); name=clean(d.get('name')); contact=clean(d.get('contact'),30); group=d.get('group'); city=clean(d.get('city'))
        if not name or not city or group not in GROUPS or not valid_contact(contact) or d.get('consent') is not True:
            return err('Enter valid details and explicitly agree to be listed.')
        normalized=re.sub(r'\D','',contact)
        try:
            cursor=db().execute('INSERT INTO donors(name,contact,blood_group,city,consent,willing,created_at) VALUES(?,?,?,?,1,?,?)',
                                (name,normalized,group,city,int(d.get('willing') is True),now()))
            commit_change()
        except sqlite3.IntegrityError: return err('A donor with this contact is already registered.',409)
        return jsonify(id=cursor.lastrowid,message='Donor registered successfully.'),201
    @app.get('/api/stock')
    def stock():
        group=request.args.get('group',''); city=clean(request.args.get('city'))
        if group not in GROUPS or not city: return err('Choose a blood group and enter a city.')
        items=stock_rows(group,city)
        institutions=rows("SELECT id,name,city FROM institutions WHERE verified=1 AND LOWER(city)=LOWER(?) ORDER BY name",(city,))
        return jsonify(items=items,institutions=institutions,today=today())
    @app.post('/api/requests')
    def submit_request():
        d=data(); group=d.get('group'); city=clean(d.get('city')); contact=clean(d.get('contact'),30)
        name=clean(d.get('name')); units=positive(d.get('units'))
        if not name or group not in GROUPS or not city or not valid_contact(contact) or units is None:
            return err('Enter a valid name, blood group, city, contact and positive number of units.')
        rid='LD-'+secrets.token_hex(6).upper()
        db().execute('INSERT INTO requests(id,name,blood_group,units,city,contact,status,created_at) VALUES(?,?,?,?,?,?,?,?)',
                     (rid,name,group,units,city,contact,'Pending',now()))
        db().execute('INSERT INTO request_history(request_id,old_status,new_status,changed_at) VALUES(?,?,?,?)',(rid,None,'Pending',now()))
        commit_change()
        return jsonify(id=rid,status='Pending',message='Request submitted. Save your tracking ID.'),201
    @app.get('/api/requests/<rid>')
    def track(rid):
        item=one('SELECT id,blood_group,units,city,status,created_at FROM requests WHERE id=?',(rid.strip().upper(),))
        if not item: return err('No request found. Verify the tracking ID.',404)
        return jsonify(item=dict(item),history=rows('SELECT new_status,changed_at FROM request_history WHERE request_id=? ORDER BY id',(item['id'],)))
    @app.post('/api/login')
    def login():
        d=data(); user=one('SELECT * FROM users WHERE username=?',(clean(d.get('username')),))
        if not user or not check_password_hash(user['password_hash'],str(d.get('password',''))): return err('Invalid username or password.',401)
        session.clear(); session.update(uid=user['id'],role=user['role'],csrf=secrets.token_urlsafe(24))
        audit('Signed in','Admin console'); commit_change()
        return jsonify(admin=True,csrf=session['csrf'])
    @app.post('/api/logout')
    def logout():
        session.clear(); session['csrf']=secrets.token_urlsafe(24)
        return jsonify(admin=False,csrf=session['csrf'])
    @app.get('/api/admin')
    def admin_data():
        if not admin(): return err('Admin sign-in required.',403)
        stocks=stock_rows()
        alerts=[]
        outbound={r['offering_stock_id']:r['units'] for r in rows("SELECT offering_stock_id,SUM(units) AS units FROM transfers WHERE status IN ('Proposed','Accepted') GROUP BY offering_stock_id")}
        inbound={r['receiving_stock_id']:r['units'] for r in rows("SELECT receiving_stock_id,SUM(units) AS units FROM transfers WHERE status IN ('Proposed','Accepted') GROUP BY receiving_stock_id")}
        for r in stocks:
            if r['shortage']:
                need=max(0,r['minimum_units']-r['usable_units']-inbound.get(r['id'],0))
                sources=[]
                for src in stocks:
                    surplus=src['usable_units']-src['minimum_units']-outbound.get(src['id'],0)
                    if need>0 and src['institution_id']!=r['institution_id'] and src['blood_group']==r['blood_group'] and src['city'].lower()==r['city'].lower() and src['status']=='Available' and surplus>=need:
                        sources.append({'name':src['name'],'stock_id':src['id'],'units':src['usable_units'],'reserve':src['minimum_units'],'surplus':surplus})
                alerts.append(dict(r,sources=sources,outstanding_units=need))
        return jsonify(stocks=stocks,alerts=alerts,donors=rows('SELECT * FROM donors ORDER BY id DESC'),
                       requests=rows('SELECT * FROM requests ORDER BY created_at DESC'),
                       transfers=rows('''SELECT x.*,a.name AS receiving,b.name AS offering
                           FROM transfers x JOIN inventory i ON i.id=x.receiving_stock_id
                           JOIN inventory j ON j.id=x.offering_stock_id
                           JOIN institutions a ON a.id=i.institution_id JOIN institutions b ON b.id=j.institution_id
                           ORDER BY x.id DESC'''),logs=rows('SELECT action,target,created_at FROM audit_log ORDER BY id DESC LIMIT 30'))
    @app.post('/api/admin/donors/<int:did>')
    def donor_update(did):
        if not admin(): return err('Admin sign-in required.',403)
        if not one('SELECT id FROM donors WHERE id=?',(did,)): return err('Donor not found.',404)
        d=data()
        if type(d.get('consent')) is not bool or type(d.get('willing')) is not bool:return err('Invalid donor settings.')
        db().execute('UPDATE donors SET consent=?,willing=? WHERE id=?',(int(d['consent']),int(d['willing']),did))
        audit('Updated donor preferences',str(did)); commit_change()
        return jsonify(message='Donor preferences saved.')
    @app.post('/api/admin/stock')
    @app.post('/api/admin/stock/<int:sid>')
    def update_stock(sid=None):
        if not admin(): return err('Admin sign-in required.',403)
        d=data()
        units=positive(d.get('units'),True)
        minimum=positive(d.get('minimum'),True)
        expiry,reported=d.get('expiry'),d.get('reported')
        if units is None or minimum is None:
            return err('Units and minimum must be whole numbers from 0 to 1000.')
        if not date_valid(expiry) or not date_valid(reported) or reported>today():
            return err('Enter valid dates. The report date cannot be in the future.')

        # Keep the comparison and write together so a second editor cannot lose an addition.
        db().execute('BEGIN IMMEDIATE')
        if sid is None:
            institution=positive(d.get('institution'))
            group=d.get('group')
            if group not in GROUPS or not one('SELECT id FROM institutions WHERE id=? AND verified=1',(institution,)):
                return err('Select a verified institution and blood group.')
            if expiry<today():
                return err('Choose an expiry date of today or later.')
            if one('SELECT id FROM inventory WHERE institution_id=? AND blood_group=?',(institution,group)):
                return err('This report already exists. Search again and edit the existing row.',409)
            sid=db().execute('INSERT INTO inventory(institution_id,blood_group,units,expiry_date,reported_date) VALUES(?,?,?,?,?)',
                             (institution,group,units,expiry,reported)).lastrowid
            action=f'Created stock ({group}): {units} units'
            status=201
        else:
            stock=one("""SELECT i.*, COALESCE(t.minimum_units,3) AS minimum_units FROM inventory i
                         LEFT JOIN thresholds t USING(institution_id,blood_group) WHERE i.id=?""",(sid,))
            if not stock: return err('Stock record not found.',404)
            institution,group=stock['institution_id'],stock['blood_group']
            if 'expected' in d and d['expected']!={k:stock[k] for k in ('units','expiry_date','reported_date','minimum_units')}:
                return err('Stock changed since this page loaded. Close this window and search again.',409)
            db().execute('UPDATE inventory SET units=?,expiry_date=?,reported_date=? WHERE id=?',(units,expiry,reported,sid))
            action=f"Updated stock ({group}): {stock['units']} → {units} units"
            status=200
        db().execute('INSERT INTO thresholds(institution_id,blood_group,minimum_units) VALUES(?,?,?) ON CONFLICT(institution_id,blood_group) DO UPDATE SET minimum_units=excluded.minimum_units',(institution,group,minimum))
        audit(action,str(sid))
        commit_change()
        return jsonify(id=sid,message=f'{group} stock saved. Reported units: {units}.'),status
    @app.post('/api/admin/requests/<rid>')
    def update_request(rid):
        if not admin(): return err('Admin sign-in required.',403)
        db().execute('BEGIN IMMEDIATE')
        rec=one('SELECT status FROM requests WHERE id=?',(rid,))
        if not rec:return err('Request not found.',404)
        target=data().get('status'); allowed=STATES[STATES.index(rec['status'])+1:STATES.index(rec['status'])+2]
        if target not in allowed: return err('Choose the next valid status in the workflow.')
        db().execute('UPDATE requests SET status=? WHERE id=?',(target,rid))
        db().execute('INSERT INTO request_history(request_id,old_status,new_status,changed_at) VALUES(?,?,?,?)',(rid,rec['status'],target,now()))
        if target=='Matched': db().execute('INSERT INTO matches(request_id,source,units,created_at) VALUES(?,?,?,?)',(rid,'Demo administrator reviewed a potential match',one('SELECT units FROM requests WHERE id=?',(rid,))[0],now()))
        audit('Request status → '+target,rid);commit_change()
        return jsonify(message='Request status updated.')
    @app.post('/api/admin/transfers')
    def propose_transfer():
        if not admin(): return err('Admin sign-in required.',403)
        db().execute('BEGIN IMMEDIATE')
        d=data(); receiving=positive(d.get('receiving')); offering=positive(d.get('offering')); units=positive(d.get('units'))
        stocks={r['id']:r for r in stock_rows()}
        a,b=stocks.get(receiving),stocks.get(offering)
        if not a or not b or not units or not a['shortage'] or b['status']!='Available' or a['blood_group']!=b['blood_group'] or a['city'].lower()!=b['city'].lower() or a['institution_id']==b['institution_id']:
            return err('Select a current shortage and an eligible same-city institution.')
        reserved=one("SELECT COALESCE(SUM(units),0) FROM transfers WHERE offering_stock_id=? AND status IN ('Proposed','Accepted')",(offering,))[0]
        inbound=one("SELECT COALESCE(SUM(units),0) FROM transfers WHERE receiving_stock_id=? AND status IN ('Proposed','Accepted')",(receiving,))[0]
        if units>min(a['minimum_units']-a['usable_units']-inbound,b['usable_units']-b['minimum_units']-reserved):
            return err('Proposal exceeds the outstanding shortage or available surplus above reserve.')
        cursor=db().execute('INSERT INTO transfers(receiving_stock_id,offering_stock_id,blood_group,units,status,created_at) VALUES(?,?,?,?,?,?)',(receiving,offering,a['blood_group'],units,'Proposed',now()))
        audit('Proposed campus exchange',str(cursor.lastrowid));commit_change()
        return jsonify(message='Transfer proposal recorded for review. No physical transfer is confirmed.'),201
    @app.post('/api/admin/transfers/<int:tid>')
    def review_transfer(tid):
        if not admin(): return err('Admin sign-in required.',403)
        db().execute('BEGIN IMMEDIATE')
        item=one('SELECT * FROM transfers WHERE id=?',(tid,)); target=data().get('status')
        if not item or item['status']!='Proposed' or target not in ('Accepted','Declined'): return err('Choose a pending proposal and a valid decision.')
        if target=='Accepted':
            stocks={r['id']:r for r in stock_rows()}; a,b=stocks.get(item['receiving_stock_id']),stocks.get(item['offering_stock_id'])
            reserved=one("SELECT COALESCE(SUM(units),0) FROM transfers WHERE offering_stock_id=? AND status IN ('Proposed','Accepted')",(item['offering_stock_id'],))[0]
            if not a or not b or not a['shortage'] or b['status']!='Available' or b['usable_units']-b['minimum_units']<reserved:
                return err('Stock changed. Decline this proposal and review a fresh recommendation.')
        db().execute('UPDATE transfers SET status=? WHERE id=?',(target,tid));audit('Campus exchange '+target,str(tid));commit_change()
        return jsonify(message='Coordination decision saved; stock has not been physically moved.')
    with app.app_context():
        db().executescript((ROOT/'schema.sql').read_text())
        if not one('SELECT id FROM users LIMIT 1'):
            db().execute('INSERT INTO users(username,password_hash,role) VALUES(?,?,?)',('admin',generate_password_hash(DEMO_PASSWORD),'admin'))
            for n,city,verify in [('Demo Campus North','Bengaluru',1),('Demo Campus East','Bengaluru',1),('Demo Bank Central','Bengaluru',1),('Demo Bank Mysuru','Mysuru',1)]:
                db().execute('INSERT INTO institutions(name,city,verified) VALUES(?,?,?)',(n,city,verify))
            for name,contact,bg,city,consent,willing in [
                ('Demo Donor 01','0000000001','A+','Bengaluru',1,1),('Demo Donor 02','0000000002','A+','Bengaluru',1,1),
                ('Demo Donor 03','0000000003','O+','Bengaluru',1,1),('Demo Donor 04','0000000004','B+','Bengaluru',1,1),
                ('Demo Donor 05','0000000005','O-','Bengaluru',1,1),('Demo Donor 06','0000000006','A+','Bengaluru',0,1),
                ('Demo Donor 07','0000000007','A+','Bengaluru',1,0),('Demo Donor 08','0000000008','A+','Mysuru',1,1),
                ('Demo Donor 09','0000000009','AB+','Bengaluru',1,1)]:
                db().execute('INSERT INTO donors(name,contact,blood_group,city,consent,willing,created_at) VALUES(?,?,?,?,?,?,?)',(name,contact,bg,city,consent,willing,now()))
            for iid,bg,u,exp,rep,minimum in [(1,'A+',6,ago(-12),today(),4),(1,'O-',1,ago(-14),today(),3),(1,'B+',0,ago(-5),today(),3),(2,'A+',5,ago(-9),ago(5),3),(2,'O-',7,ago(-20),today(),3),(2,'B+',5,ago(-15),today(),3),(3,'A+',3,ago(-8),today(),3),(3,'AB+',4,ago(1),today(),2),(3,'O+',9,ago(-11),today(),4),(4,'A+',5,ago(-8),today(),2)]:
                db().execute('INSERT INTO inventory(institution_id,blood_group,units,expiry_date,reported_date) VALUES(?,?,?,?,?)',(iid,bg,u,exp,rep))
                db().execute('INSERT INTO thresholds(institution_id,blood_group,minimum_units) VALUES(?,?,?)',(iid,bg,minimum))
            for rid,bg,u,st in [('LD-DEMO-007','A+',2,'Under review'),('LD-DEMO-008','O-',2,'Pending')]:
                db().execute('INSERT INTO requests(id,name,blood_group,units,city,contact,status,created_at) VALUES(?,?,?,?,?,?,?,?)',(rid,'Demo Requester',bg,u,'Bengaluru','0000000000',st,now()))
                db().execute('INSERT INTO request_history(request_id,old_status,new_status,changed_at) VALUES(?,?,?,?)',(rid,None,'Pending',now()))
                if st!='Pending': db().execute('INSERT INTO request_history(request_id,old_status,new_status,changed_at) VALUES(?,?,?,?)',(rid,'Pending',st,now()))
            db().commit()
    return app

if __name__=='__main__':
    create_app().run(host='127.0.0.1',port=int(os.environ.get('PORT','5000')),debug=False)
