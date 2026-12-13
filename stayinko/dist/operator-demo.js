import {renderOperatorOverview} from './operator-dashboard.js';

const sampleReport = {
  kind:'post',title:'샘플 · 여행 후기 게시글',reason:'spam',
  decision:'pending',created_at:'2026-12-12T02:30:00Z',
};
const sample = {
  members:24,monthly_posts:38,reports:1,hidden_posts:2,
  help:3,reviews:2,deletions:0,
  pending_reports:[sampleReport],recent_reports:[sampleReport],
  recent:[{action:'listing_approval',outcome:'approved',occurred_at:'2026-12-12T01:10:00Z'}],
};

export function mountOperatorDemo(container) {
  renderOperatorOverview(container,sample,{readOnly:true});
}
