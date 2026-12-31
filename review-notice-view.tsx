// The end-of-turn review's notice in the transcript: a marker between the conversation's rows naming what the review
// changed (a skill created, patched or deleted; a memory entry added, patched or removed).

import { Marker } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { EntryRendererProps } from "@earendil-works/pi-roam/v1/web/transcript";
import type { ReviewNoticeData } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./review-notice.module.css";

/** Draws a `pi-roam-self-improvement.review` entry: the review's title, then one line per change joined by " · ". */
export function ReviewNoticeView({ entry }: EntryRendererProps<ReviewNoticeData>) {
	const { t } = useMessages(messages);
	const lines = entry.data.actions.map((action) => {
		if (action.kind === "skill") {
			if (action.action === "created") return t("reviewSkillCreated", action.name);
			if (action.action === "patched") return t("reviewSkillPatched", action.name);
			return t("reviewSkillDeleted", action.name);
		}
		const label = action.scope === "device" ? t("reviewLabelDevice") : t("reviewLabelWorkspace");
		if (action.action === "add") return t("reviewMemoryAdd", label, action.preview);
		if (action.action === "patch") return t("reviewMemoryPatch", label, action.preview);
		return t("reviewMemoryRemove", label, action.preview);
	});
	return (
		<Marker.Root className={styles.notice} data-skills-review="" placement="center">
			<Marker.Label className={styles.label}>{`${t("reviewTitle")}: ${lines.join(" · ")}`}</Marker.Label>
		</Marker.Root>
	);
}
