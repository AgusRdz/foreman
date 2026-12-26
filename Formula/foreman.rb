# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.33"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.33/foreman-darwin-arm64.tar.gz"
      sha256 "534882ea3a2b614e9e6c4691abd84961353834589a1475e934dbcc1b9bb7f629"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.33/foreman-darwin-x64.tar.gz"
      sha256 "432d0942aba931c256f709f2d0c221a9c8d543c9bc0ef76fac1117005ad2333c"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.33/foreman-linux-arm64.tar.gz"
      sha256 "fb7e1feed385116feaeba59cb9ea053db04349871c38004864635b5dd5a37dc6"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.33/foreman-linux-x64.tar.gz"
      sha256 "2d1123cebd8b049a096c7b70116abaf03c6d0600e80f7559ebc7dfbc4b5dc10d"
    end
  end

  def install
    libexec.install Dir["*"]
    bin.install_symlink libexec/"foreman"
  end

  def caveats
    <<~EOS
      To finish, add foreman's hooks to Claude Code and start it at every logon:
        foreman install-hooks
        foreman install-autostart
      Then open http://127.0.0.1:7430. Homebrew updates it: brew upgrade agusrdz/foreman/foreman
    EOS
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/foreman version")
  end
end
