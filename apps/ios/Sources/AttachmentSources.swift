import AVFoundation
import PhotosUI
import SwiftUI
import UniformTypeIdentifiers
import Vision
import VisionKit

enum AttachmentSource: String, Identifiable {
    case text, scan, camera, library, audio, file
    var id: Self { self }
}

struct AttachmentMenu: View {
    let choose: (AttachmentSource) -> Void

    private func option(_ source: AttachmentSource, _ title: LocalizedStringKey, _ symbol: String) -> some View {
        Button { choose(source) } label: { Label(title, systemImage: symbol) }
    }

    var body: some View {
        Menu {
            Section {
                if VNDocumentCameraViewController.isSupported {
                    option(.text, "扫描文本", "text.viewfinder")
                    option(.scan, "扫描文稿", "doc.viewfinder")
                }
                if UIImagePickerController.isSourceTypeAvailable(.camera) {
                    option(.camera, "拍照或录像", "camera")
                }
                option(.library, "选择照片或视频", "photo.on.rectangle")
            }
            Section {
                option(.audio, "录制音频", "waveform")
                option(.file, "附加文件", "doc")
            }
        } label: {
            Image(systemName: "paperclip").frame(maxWidth: .infinity, minHeight: 44).contentShape(Rectangle())
        }
        .menuOrder(.fixed)
        .accessibilityLabel("附件")
        .accessibilityIdentifier("attachmentMenu")
    }
}

typealias ImportCompletion = (Result<ManuscriptImport, Error>?) -> Void

struct AttachmentSourceView: View {
    let source: AttachmentSource
    let complete: ImportCompletion
    @State private var ready = false
    @State private var processing = false

    var body: some View {
        Group {
            if processing {
                ProgressView("正在导入附件")
            } else if source == .audio {
                VoiceRecording(complete: complete)
            } else if ready || source == .file || source == .library {
                AttachmentPicker(source: source, processing: { processing = true }, complete: complete)
                    .ignoresSafeArea()
            } else {
                ProgressView().task {
                    if await AVCaptureDevice.requestAccess(for: .video) {
                        ready = true
                    } else {
                        complete(.failure(ImportFailure.permission))
                    }
                }
            }
        }
    }
}

private struct AttachmentPicker: UIViewControllerRepresentable {
    let source: AttachmentSource
    let processing: () -> Void
    let complete: ImportCompletion

    func makeCoordinator() -> Coordinator { Coordinator(picker: self) }
    func updateUIViewController(_ controller: UIViewController, context: Context) {}

    func makeUIViewController(context: Context) -> UIViewController {
        switch source {
        case .file:
            let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.data], asCopy: true)
            picker.delegate = context.coordinator
            return picker
        case .library:
            var config = PHPickerConfiguration()
            config.filter = .any(of: [.images, .videos])
            // Preserve the current HEIC representation instead of requesting a JPEG export.
            config.preferredAssetRepresentationMode = .current
            let picker = PHPickerViewController(configuration: config)
            picker.delegate = context.coordinator
            return picker
        case .camera:
            let picker = UIImagePickerController()
            picker.sourceType = .camera
            picker.mediaTypes = UIImagePickerController.availableMediaTypes(for: .camera) ?? [UTType.image.identifier]
            picker.delegate = context.coordinator
            return picker
        case .text, .scan:
            let picker = VNDocumentCameraViewController()
            picker.delegate = context.coordinator
            return picker
        case .audio:
            preconditionFailure("Audio uses VoiceRecording")
        }
    }

    final class Coordinator: NSObject, UIDocumentPickerDelegate, PHPickerViewControllerDelegate,
                             UIImagePickerControllerDelegate, UINavigationControllerDelegate, VNDocumentCameraViewControllerDelegate {
        let picker: AttachmentPicker
        init(picker: AttachmentPicker) { self.picker = picker }

        func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { picker.complete(nil) }
        func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
            guard let url = urls.first else { picker.complete(nil); return }
            // asCopy gives us an app-owned Inbox copy, not access to the original.
            defer { try? FileManager.default.removeItem(at: url) }
            picker.complete(Result { .file(try ImportedFile(url: url)) })
        }

        func picker(_ controller: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
            guard let provider = results.first?.itemProvider else { picker.complete(nil); return }
            // A Live Photo can also advertise a movie. Ask for the still image first.
            let type = [UTType.heic, .heif, .movie].first {
                provider.hasItemConformingToTypeIdentifier($0.identifier)
            } ?? .image
            let complete = picker.complete
            picker.processing()
            provider.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, _ in
                let result = Result<ManuscriptImport, Error> {
                    guard let url else { throw ImportFailure.unreadable }
                    return .file(try ImportedFile(url: url))
                }
                DispatchQueue.main.async { complete(result) }
            }
        }

        func imagePickerControllerDidCancel(_ controller: UIImagePickerController) { picker.complete(nil) }
        func imagePickerController(_ controller: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            picker.complete(Result {
                if let video = info[.mediaURL] as? URL { return .file(try ImportedFile(url: video)) }
                if let url = info[.imageURL] as? URL, ["heic", "heif"].contains(url.pathExtension.lowercased()) {
                    return .file(try ImportedFile(url: url))
                }
                guard let photo = info[.originalImage] as? UIImage, let data = photo.jpegData(compressionQuality: 0.9)
                else { throw ImportFailure.unreadable }
                return .file(try ImportedFile(name: "Photo.jpg", data: data))
            })
        }

        func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) { picker.complete(nil) }
        func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFailWithError error: Error) {
            picker.complete(.failure(error))
        }
        func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFinishWith scan: VNDocumentCameraScan) {
            let textOnly = picker.source == .text
            let complete = picker.complete
            picker.processing()
            DispatchQueue.global(qos: .userInitiated).async {
                let result = Result { try scan.manuscriptImport(textOnly: textOnly) }
                DispatchQueue.main.async { complete(result) }
            }
        }
    }
}

private extension VNDocumentCameraScan {
    func manuscriptImport(textOnly: Bool) throws -> ManuscriptImport {
        guard pageCount > 0 else { throw ImportFailure.unreadable }
        if textOnly {
            var lines: [String] = []
            for index in 0..<pageCount {
                try autoreleasepool {
                    guard let image = imageOfPage(at: index).cgImage else { throw ImportFailure.unreadable }
                    let request = VNRecognizeTextRequest()
                    request.automaticallyDetectsLanguage = true
                    try VNImageRequestHandler(cgImage: image).perform([request])
                    lines += request.results?.compactMap { $0.topCandidates(1).first?.string } ?? []
                }
            }
            guard !lines.isEmpty else { throw ImportFailure.noText }
            return .text(lines.joined(separator: "\n"))
        }
        let url = URL.temporaryDirectory.appending(component: UUID().uuidString + ".pdf")
        defer { try? FileManager.default.removeItem(at: url) }
        try UIGraphicsPDFRenderer(bounds: .zero).writePDF(to: url) { context in
            for index in 0..<pageCount {
                autoreleasepool {
                    let page = imageOfPage(at: index)
                    let bounds = CGRect(origin: .zero, size: page.size)
                    context.beginPage(withBounds: bounds, pageInfo: [:])
                    page.draw(in: bounds)
                }
            }
        }
        guard let bytes = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize, bytes <= ImportedFile.limit
        else { throw ImportFailure.tooLarge }
        return .file(try ImportedFile(name: "Scan.pdf", data: Data(contentsOf: url)))
    }
}

private struct VoiceRecording: View {
    let complete: ImportCompletion
    @State private var recorder: AVAudioRecorder?
    @State private var started: Date?
    @State private var previousCategory: AVAudioSession.Category?
    @State private var duration: TimeInterval?
    @Environment(\.scenePhase) private var phase

    var body: some View {
        NavigationStack {
            VStack(spacing: 16) {
                Image(systemName: "waveform").font(.largeTitle).foregroundStyle(.red)
                if let duration {
                    Text(Duration.seconds(duration).formatted(.time(pattern: .minuteSecond)))
                        .font(.largeTitle.monospacedDigit())
                } else if let started {
                    Text(started, style: .timer).font(.largeTitle.monospacedDigit())
                } else {
                    ProgressView()
                }
            }
            .navigationTitle("录制音频")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") { complete(nil) }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("完成") {
                        guard let recorder else { return }
                        recorder.stop()
                        complete(Result { .file(try ImportedFile(name: "Recording.m4a", data: Data(contentsOf: recorder.url))) })
                    }
                    .disabled(recorder == nil)
                }
            }
        }
        .presentationDetents([.medium])
        .task {
            let granted = await AVAudioApplication.requestRecordPermission()
            guard !Task.isCancelled else { return }
            guard granted else { complete(.failure(ImportFailure.permission)); return }
            do {
                let session = AVAudioSession.sharedInstance()
                previousCategory = session.category
                try session.setCategory(.record)
                try session.setActive(true)
                let url = URL.temporaryDirectory.appending(component: UUID().uuidString + ".m4a")
                let input = try AVAudioRecorder(url: url, settings: [
                    AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 44100,
                    AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 64000
                ])
                recorder = input
                // Stop below the 20 MiB limit but let the author keep the recording.
                guard input.record(forDuration: 2400) else { throw ImportFailure.unreadable }
                started = Date()
                while !Task.isCancelled {
                    try await Task.sleep(for: .seconds(1))
                    if !input.isRecording {
                        if duration == nil, let started { duration = Date().timeIntervalSince(started) }
                        break
                    }
                }
            } catch {
                if !Task.isCancelled { complete(.failure(error)) }
            }
        }
        .onChange(of: phase) { _, value in
            if value == .background, let recorder, recorder.isRecording {
                duration = recorder.currentTime
                recorder.stop()
            }
        }
        .onDisappear {
            recorder?.stop()
            recorder?.deleteRecording()
            if let previousCategory {
                let session = AVAudioSession.sharedInstance()
                try? session.setActive(false, options: .notifyOthersOnDeactivation)
                try? session.setCategory(previousCategory)
            }
        }
    }
}
