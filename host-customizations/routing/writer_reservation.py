#!/usr/bin/env python3
"""Atomic daily writer reservation; no scheduler, provider calls or remote writes."""
import argparse
from contextlib import contextmanager
from datetime import date, datetime
import fcntl
import json
from pathlib import Path
import tempfile
from zoneinfo import ZoneInfo




def now():
    return datetime.now(ZoneInfo('UTC')).isoformat()


@contextmanager
def locked(directory):
    directory.mkdir(parents=True, exist_ok=True)
    with (directory / '.dispatch.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield


def apply(directory, command, owner=None, worker=None, covered_from=None, covered_until=None, proof=None):
    with locked(directory):
        path = directory / 'dispatch.json'
        data = json.loads(path.read_text()) if path.exists() else None
        if command == 'inspect':
            return data or {'status': 'unclaimed'}
        if command == 'claim':
            if data and data['status'] != 'retired':
                return {'status': 'occupied', 'reservation': data}
            if not owner or not covered_from or not covered_until:
                raise ValueError('claim requires owner and both original coverage boundaries')
            if datetime.fromisoformat(covered_from) >= datetime.fromisoformat(covered_until):
                raise ValueError('invalid coverage boundaries')
            if data and (data['covered_from'], data['covered_until']) != (covered_from, covered_until):
                raise ValueError('resumption must retain original coverage')
            history = (data.get('history', []) + [{k:v for k,v in data.items() if k != 'history'}]) if data else []
            data = {'date': directory.name, 'status': 'launching', 'owner': owner,
                    'worker_agent_id': None, 'covered_from': covered_from, 'covered_until': covered_until,
                    'history': history, 'claimed_at': now()}
        else:
            if not data or data.get('owner') != owner:
                raise ValueError('reservation owner mismatch')
            if command == 'bind':
                if data['status'] != 'launching' or data.get('worker_agent_id') or not worker:
                    raise ValueError('reservation is already bound or not launching')
                data.update(status='running', worker_agent_id=worker)
            elif command == 'retire':
                if not worker or data.get('worker_agent_id') != worker or not proof:
                    raise ValueError('requires bound worker and fresh Paseo status proof')
                evidence = json.loads(proof.read_text())
                evidence = evidence.get('structuredContent', evidence)
                snapshot = evidence.get('snapshot', {})
                observed = snapshot.get('status', evidence.get('status'))
                # Fail closed on absent/ambiguous identity or any active turn.
                if (snapshot.get('id') != worker or observed not in {'idle', 'error', 'closed'}
                        or snapshot.get('activeTurn') or datetime.now().timestamp() - proof.stat().st_mtime > 60):
                    raise ValueError('writer has not been verified ended; no retirement')
                data.update(status='retired', retired_at=now(), ended_status=observed, ended_proof=str(proof))
            else:
                raise ValueError('unsupported command')
        data['updated_at'] = now()
        with tempfile.NamedTemporaryFile('w', dir=directory, delete=False) as out:
            out.write(json.dumps(data, ensure_ascii=False, indent=2) + '\n')
            temp = Path(out.name)
        temp.replace(path)
        return data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('command', choices=['inspect','claim','bind','retire'])
    parser.add_argument('--date', required=True)
    parser.add_argument('--state-dir', required=True, type=Path)
    parser.add_argument('--owner')
    parser.add_argument('--worker')
    parser.add_argument('--covered-from')
    parser.add_argument('--covered-until')
    parser.add_argument('--ended-proof', type=Path)
    args = parser.parse_args()
    day = date.fromisoformat(args.date).isoformat()
    try:
        result = apply(args.state_dir / day, args.command, args.owner, args.worker, args.covered_from, args.covered_until, args.ended_proof)
    except (ValueError, OSError, KeyError) as exc:
        print(json.dumps({'status':'blocked', 'error':str(exc)}))
        return 2
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 3 if result['status'] == 'occupied' else 0


if __name__ == '__main__':
    raise SystemExit(main())
