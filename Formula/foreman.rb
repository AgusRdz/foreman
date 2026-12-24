# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.19"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.19/foreman-darwin-arm64.tar.gz"
      sha256 "d4825f2aa4004cdc947d23b5931e9be982c744c32eb7f91de237a61d1b54663c"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.19/foreman-darwin-x64.tar.gz"
      sha256 "46722877e63bf92060e1ec8d853f217f11fd5f0cc1e19a51a01025bd9db2757f"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.19/foreman-linux-arm64.tar.gz"
      sha256 "f66f7d7e7bfab55b0049a57d4f7171d3227e9613ec672a76136d6059c2baf0cf"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.19/foreman-linux-x64.tar.gz"
      sha256 "11016ce1c0d56c9e727fd1332bc0d45cef7c853de1991f0dfe1ff93b804a489e"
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
