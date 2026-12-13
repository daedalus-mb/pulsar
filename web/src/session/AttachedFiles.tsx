import { FileIcon } from "lucide-react";
import { type AttachedRef, attachedPreviews } from "../lib/attachments.ts";

export function AttachedFiles({ files }: { files: AttachedRef[] }) {
	return (
		<ul
			className="flex flex-wrap gap-2 mt-2 first:mt-0 !p-0 !mb-0 !list-none [&>li]:min-w-0 [&>li]:max-w-full [&>li]:!p-0 [&>li]:!m-0"
			aria-label="Attachments"
		>
			{files.map((f) => {
				const preview = f.type.startsWith("image/")
					? attachedPreviews.get(f.path)
					: undefined;
				return (
					<li key={f.path} title={f.path}>
						{preview ? (
							<img
								className="block size-24 rounded-[10px] object-cover shadow-[0_0_0_1px_var(--ds-border)]"
								src={preview}
								alt={f.name}
							/>
						) : (
							<span className="inline-flex items-center gap-1.5 max-w-full px-[10px] py-2 rounded-lg bg-[color-mix(in_srgb,currentColor_8%,transparent)] shadow-[inset_0_0_0_1px_color-mix(in_srgb,currentColor_14%,transparent)] text-[length:var(--ds-text-footnote)]">
								<FileIcon
									className="flex-none size-3.5 opacity-75"
									aria-hidden="true"
								/>
								<span className="truncate font-medium">{f.name}</span>
								<span className="flex-none opacity-70 ds-num">{f.size}</span>
							</span>
						)}
					</li>
				);
			})}
		</ul>
	);
}
