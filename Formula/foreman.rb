# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.43"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.43/foreman-darwin-arm64.tar.gz"
      sha256 "1e4cff52deeb8cedf0b9728f2e0de9bffb787e15a8e0752a20ef723fd09b0c11"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.43/foreman-darwin-x64.tar.gz"
      sha256 "d8192f45fbf3b8f7dfc06be63f4fb31cd095d6b443c796d66d650ae0b218707a"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.43/foreman-linux-arm64.tar.gz"
      sha256 "ab55219c5e7aded611eaa4e7c9ce0b006d3321a8faab1a1ff2fad053cc2abf79"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.43/foreman-linux-x64.tar.gz"
      sha256 "317b58a91010bdcb1ebfdd28113a220e94c6f083446604f7fe3f0a71658fadfc"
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
