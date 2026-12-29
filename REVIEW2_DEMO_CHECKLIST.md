# Review 2: capture actual results

## Testing slides 11–13
Run `python -m unittest -v test_app` using the project's virtual environment. The included development run passed 28 tests, including all 24 review cases. Use the recorded run as **automated backend API testing**; repeat the browser demonstration separately before presenting. Browser verification was unavailable in the build workspace.

## Results slides 14–15
Take actual screenshots from the locally running website after checking the following:

- donor search: A+ / Bengaluru
- blood availability: A+ / Bengaluru, including Unknown stale report
- request tracking: LD-DEMO-007 or ID obtained after new request
- campus exchange: Admin console → Campus exchange, displaying O− deficit and positive surplus at the source
- transfer proposal and acceptance: proposer and audit record

In the methodology/implementation section, explain the added **reserve-aware Campus Blood Exchange** algorithm: shortage, available surplus, exact group/city matching, proposal and decision. Do not describe this as a completed physical transfer. The inventory reports stay unchanged when an administrator accepts a proposal.
