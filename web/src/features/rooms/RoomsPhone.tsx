import { ArrowUpRightIcon, FolderIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import { api, errorText } from "../../api/client.ts";
import { ContentSkeleton } from "../../components/ui/ContentSkeleton.tsx";
import type { PageProps } from "../../lib/registry.tsx";
import { navigate } from "../../lib/router.ts";
import { observer } from "../../lib/signals.ts";
import { showToast } from "../../lib/store.ts";
import { IonButton } from "../../mobile/ionic.ts";
import { PageShell } from "../../mobile/ui/PageShell.tsx";
import { SheetShell } from "../../mobile/ui/SheetShell.tsx";
import "../control/control.css";
import "./rooms.css";
import { modalTitle, RoomModalBody } from "./RoomModals.tsx";
import {
	RoomActionButtons,
	RoomFilterBar,
	RoomListPane,
	RoomWorkspace,
} from "./RoomWorkspace.tsx";
import { useRoomsData } from "./useRooms.ts";

export const RoomsPhone = observer(function RoomsPhone({
	arg,
	params,
}: PageProps) {
	const data = useRoomsData(arg, params, true);
	const [archiving, setArchiving] = useState(false);

	const openRoom = (slug: string) =>
		navigate({ view: "page", name: "rooms", arg: slug });

	const detailRoom = data.detail?.room;

	async function togglePhoneArchive() {
		if (!detailRoom || archiving) return;
		setArchiving(true);
		try {
			await api.archiveRoom(detailRoom.slug, !detailRoom.archived);
			showToast(
				detailRoom.archived
					? `Restored room:${detailRoom.slug}`
					: `Archived room:${detailRoom.slug}`,
			);
			await data.refreshNow(detailRoom.slug);
		} catch (err) {
			showToast(errorText(err, "Could not update archive status."), "warn");
		} finally {
			setArchiving(false);
		}
	}

	if (arg) {
		return (
			<PageShell
				title={detailRoom?.title ?? arg}
				subtitle={`room:${arg}`}
				route={{ view: "page", name: "rooms", arg }}
				large={false}
				scrollY={false}
				className="rooms-phone-detail"
				testId="rooms-detail-phone"
				end={
					detailRoom ? (
						<IonButton
							aria-label={detailRoom.archived ? "Restore room" : "Archive room"}
							title={detailRoom.archived ? "Restore room" : "Archive room"}
							disabled={archiving}
							onClick={() => void togglePhoneArchive()}
						>
							{detailRoom.archived ? (
								<ArrowUpRightIcon aria-hidden="true" />
							) : (
								<FolderIcon aria-hidden="true" />
							)}
						</IonButton>
					) : undefined
				}
			>
				{data.loadingDetail && !data.detail ? (
					<ContentSkeleton label="Loading room" layout="messages" />
				) : data.detailError ? (
					<div className="p-4">
						<p className="ds-alert" role="alert">
							{data.detailError}
						</p>
					</div>
				) : data.detail ? (
					<RoomWorkspace
						detail={data.detail}
						agents={data.agents}
						onRefresh={data.refreshNow}
						mobile
						showHeader={false}
					/>
				) : null}
			</PageShell>
		);
	}

	return (
		<>
			<PageShell
				title="Groups"
				route={{ view: "page", name: "rooms" }}
				className="rooms-phone-list"
				testId="rooms-list-phone"
				end={
					<IonButton
						aria-label="New group"
						title="Create new group"
						onClick={() => data.setModal("create")}
					>
						<PlusIcon aria-hidden="true" />
					</IonButton>
				}
			>
				<div className="flex flex-col gap-3 p-3 min-w-0">
					<div className="rooms-shortcuts">
						<RoomActionButtons onModal={data.setModal} />
					</div>

					<RoomFilterBar
						kindFilter={data.kindFilter}
						setKindFilter={data.setKindFilter}
						showArchived={data.showArchived}
						setShowArchived={data.setShowArchived}
						compact
					/>

					<RoomListPane
						loading={data.loadingRooms}
						error={data.roomsError}
						rooms={data.filteredRooms}
						activeSlug={null}
						onOpen={openRoom}
					/>
				</div>
			</PageShell>

			{data.modal && (
				<SheetShell
					open
					onClose={data.closeModal}
					title={modalTitle(data.modal)}
					detents={[0, 0.85, 1]}
					initial={0.85}
					scrollBody
					testId={`rooms-${data.modal}-sheet`}
				>
					<div className="ctrl-sheet-pad">
						<RoomModalBody
							key={data.modal + params.subject}
							subject={params.subject}
							mode={data.modal}
							agents={data.agents}
							onClose={data.closeModal}
							onCreated={(slug) => {
								data.closeModal();
								void data.refreshNow(slug);
								openRoom(slug);
							}}
							mobile
						/>
					</div>
				</SheetShell>
			)}
		</>
	);
});

export default RoomsPhone;
