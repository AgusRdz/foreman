# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.32"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.32/foreman-darwin-arm64.tar.gz"
      sha256 "c950f805d02775c1732237ac90f70c6a4c24a8c33065d928fef804bdf5d1f304"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.32/foreman-darwin-x64.tar.gz"
      sha256 "2bf5f18f3f785a2714638a18442442a9f4938641a026525935d414c19c78e75a"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.32/foreman-linux-arm64.tar.gz"
      sha256 "aa649b0c96e885571dff144290c0512a4739555e7f2e38deb558ab546980f8a4"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.32/foreman-linux-x64.tar.gz"
      sha256 "9c5559a8de7fd501817d5849dd1dd189ce6d1cce8f3418240584bd2899698553"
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
