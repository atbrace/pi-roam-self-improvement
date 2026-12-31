// The self-improvement plugin's page facet: the end-of-turn review's notice in transcripts, and the plugin's texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { entryRenderer } from "@earendil-works/pi-roam/v1/web/transcript";
import { ReviewNotice } from "./contract.ts";
import { messages } from "./messages.ts";
import { ReviewNoticeView } from "./review-notice-view.tsx";

export default defineFacet((_host, self) => {
	entryRenderer(self, ReviewNotice, ReviewNoticeView);
	self.contribute(Translations, messages.translations);
});
