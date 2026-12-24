# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.17"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.17/foreman-darwin-arm64.tar.gz"
      sha256 "4a65f9354df381af1648cf77e180936a71baa671871e2ef9321a57d0b0c1a292"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.17/foreman-darwin-x64.tar.gz"
      sha256 "de6ce6e8fa859f6c34bab659dd854916b9d66c97e26df855932a4059d89fd6c2"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.17/foreman-linux-arm64.tar.gz"
      sha256 "b7b15ea213a268ed0ec92e16e45262926d956a288c9172095824884e2df95768"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.17/foreman-linux-x64.tar.gz"
      sha256 "66a7520ce414ce1c98f78f4347cdeff0d741a9b768f7ab2f37d222bfef8eb263"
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
